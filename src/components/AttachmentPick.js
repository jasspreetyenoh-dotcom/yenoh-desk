"use client";
import { useState } from "react";
import { ATTACHMENT_ACCEPT, attachmentSize, filesIssue } from "@/lib/taskAttachmentRules";

export default function AttachmentPick({ id, files = [], onChange, disabled = false }) {
  const [error, setError] = useState("");
  function choose(e) {
    const next = [...files, ...Array.from(e.target.files ?? [])];
    const issue = filesIssue(next);
    setError(issue);
    if (!issue) onChange(next);
    e.target.value = "";
  }
  return (
    <div className="task-files fld">
      <label htmlFor={id}>Attachments (optional)</label>
      <label className="task-file-pick" htmlFor={id}>
        <span aria-hidden="true">＋</span> Add files <span className="muted">Documents, ZIPs, images and media</span>
      </label>
      <input className="sr" id={id} type="file" multiple accept={ATTACHMENT_ACCEPT} onChange={choose} disabled={disabled} />
      <p className="hint">Up to 5 files, 25 MB each; 50 MB total per task.</p>
      {error && <p className="msg err" role="alert">{error}</p>}
      {files.length > 0 && <ul className="task-file-list">{files.map((file, index) => (
        <li key={index}><span className="task-file-icon" aria-hidden="true">↗</span><span className="grow"><b>{file.name}</b><small>{attachmentSize(file.size)}</small></span><button type="button" className="linkbtn" disabled={disabled} onClick={() => { onChange(files.filter((_, i) => i !== index)); setError(""); }} aria-label={`Remove ${file.name}`}>Remove</button></li>
      ))}</ul>}
    </div>
  );
}
