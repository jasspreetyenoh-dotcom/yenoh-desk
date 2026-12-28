import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ATTACHMENT_CHUNK, MAX_ATTACHMENT, STAGED_LIFETIME, fileIssue, filesIssue, downloadName } from "../src/lib/taskAttachmentRules.js";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "desk-task-files-"));
delete process.env.TURSO_DATABASE_URL;
process.env.DESK_DATA_DIR = dir;
const { run, get, transaction } = await import("../src/lib/db.js");
const { stageAttachment, writeAttachmentChunk, validateStaged, attachmentStatements, openAttachment, attachmentChunk, discardAttachment, expireAttachments, taskAttachments, deleteAttachmentRows } = await import("../src/lib/taskAttachments.js");
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
const addUser = async (name, role) => ({ id: (await run("INSERT INTO users(name,email,pass_hash,role,created_at) VALUES(?,?,?,?,?)", name, name+"@example.test", "test", role, "2026-12-28")).id, role });
const assign = (client, person, owner, title) => ({ sql: "INSERT INTO tasks(title,client_id,service_id,assignee_id,created_by,due,created_at) VALUES(?,?,1,?,?,?,?)", args: [title,client,person.id,owner.id,"2026-12-28","2026-12-28"] });

test("allows common formats, rejects executables, oversize files and invalid download names", () => {
  for (const name of ["a.zip","brief.pdf","image.png","work.DOCX","sheet.xlsx","captions.srt","design.psd"]) assert.equal(fileIssue({ name,size:1 }), "");
  for (const name of ["app.exe","file.html","script.js","noextension"]) assert.ok(fileIssue({name,size:1}));
  assert.ok(fileIssue({name:"a.zip",size:MAX_ATTACHMENT+1}));
  assert.ok(filesIssue(Array.from({length:3}, (_,i)=>({name:i+".zip",size:MAX_ATTACHMENT}))));
  assert.match(downloadName('x\r\n"ਪੰਜਾਬੀ.pdf'), /^attachment; filename\*=UTF-8''/);
  assert.ok(!/[\r\n]/.test(downloadName('x\r\n"ਪੰਜਾਬੀ.pdf')));
});

test("chunked upload, atomic association with different tasks, permissions and removal", async () => {
  const owner = await addUser("Owner","owner"), assignee = await addUser("Assignee","member"),
    other = await addUser("Other","member"), later = await addUser("Later","member"), maker = await addUser("Sales","sales");
  const client = (await run("INSERT INTO clients(name,created_at) VALUES(?,?)","Client","2026-12-28")).id;
  const bytes = Buffer.alloc(ATTACHMENT_CHUNK + 50, 37);
  assert.ok((await stageAttachment(other,{name:"brief.pdf",size:1})).error);
  const a = await stageAttachment(owner,{name:"brief.zip",size:bytes.length}), b = await stageAttachment(owner,{name:"image.png",size:3});
  assert.ok(a.id && b.id);
  assert.ok((await writeAttachmentChunk(maker,a.id,0,bytes.subarray(0,ATTACHMENT_CHUNK))).error);
  assert.ok((await writeAttachmentChunk(owner,a.id,ATTACHMENT_CHUNK,bytes.subarray(ATTACHMENT_CHUNK))).error);
  assert.equal((await writeAttachmentChunk(owner,a.id,0,bytes.subarray(0,ATTACHMENT_CHUNK))).received,ATTACHMENT_CHUNK);
  assert.equal(await transaction((tx)=>validateStaged(tx,owner,[{attachments:[a.id]}])),false);
  assert.equal((await writeAttachmentChunk(owner,a.id,ATTACHMENT_CHUNK,bytes.subarray(ATTACHMENT_CHUNK))).received,bytes.length);
  assert.ok((await writeAttachmentChunk(owner,a.id,0,bytes.subarray(0,ATTACHMENT_CHUNK))).error);
  await writeAttachmentChunk(owner,b.id,0,Buffer.from("png"));
  assert.equal(await transaction((tx)=>validateStaged(tx,maker,[{attachments:[a.id]}])),false);
  assert.equal(await transaction((tx)=>validateStaged(tx,owner,[{attachments:[a.id]},{attachments:[a.id]}])),false);
  assert.equal(await openAttachment(owner,1,a.id),null);
  const [first,second] = await transaction(async(tx)=>{
    const jobs=[{attachments:[a.id]},{attachments:[b.id]}];
    assert.equal(await validateStaged(tx,owner,jobs),true);
    await tx.batch([assign(client,assignee,owner,"First"),...attachmentStatements([a.id],owner),assign(client,other,owner,"Second"),...attachmentStatements([b.id],owner)]);
    return (await tx.all("SELECT id FROM tasks ORDER BY id")).map(x=>x.id);
  });
  await run("INSERT INTO task_steps(task_id,pos,name,person_id) VALUES(?,?,?,?)",first,0,"Later",later.id);
  assert.equal((await taskAttachments(first))[0].id,a.id);
  assert.equal((await taskAttachments(second))[0].id,b.id);
  assert.ok(await openAttachment(assignee,first,a.id));
  assert.ok(await openAttachment(later,first,a.id));
  assert.ok(await openAttachment(owner,first,a.id));
  assert.equal(await openAttachment(other,first,a.id),null);
  assert.equal(await openAttachment(assignee,second,b.id),null);
  assert.equal(await openAttachment(owner,first,b.id),null);
  assert.equal(await openAttachment(null,first,a.id),null);
  assert.deepEqual(Buffer.concat([await attachmentChunk(a.id,0),await attachmentChunk(a.id,1)]),bytes);
  await discardAttachment(owner,a.id); // attached files cannot be discarded by a draft request
  assert.ok(await openAttachment(assignee,first,a.id));
  await transaction((tx)=>tx.batch([...deleteAttachmentRows("task_id = ?",[first]),{sql:"DELETE FROM task_steps WHERE task_id = ?",args:[first]},{sql:"DELETE FROM tasks WHERE id = ?",args:[first]}]));
  assert.equal(await attachmentChunk(a.id,0),null);
  assert.ok(await openAttachment(other,second,b.id));
  const old = await stageAttachment(owner,{name:"old.txt",size:3},10);
  await writeAttachmentChunk(owner,old.id,0,Buffer.from("old"),10);
  await expireAttachments(STAGED_LIFETIME+11);
  assert.equal(await get("SELECT id FROM task_attachments WHERE id = ?",old.id),null);
  assert.equal(await attachmentChunk(old.id,0),null);
});
