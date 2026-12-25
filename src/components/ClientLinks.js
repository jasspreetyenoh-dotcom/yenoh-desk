import { addClientLink, removeClientLink } from "@/app/actions";
import { linksOf } from "@/lib/clients";
import { can } from "@/lib/roles";
import { Hidden } from "@/components/ui";
import ConfirmButton from "@/components/ConfirmButton";
import "./roles.css";

const site = (url) => new URL(url).hostname.replace(/^www\./, "");

// Everything someone needs to work for this client: brand files, logos, their pages. Shown to everyone who may open the client.
export default async function ClientLinks({ client, user, error }) {
  const links = await linksOf(client.id);
  return (
    <div className="card links" id="links">
      <h2>Files &amp; links</h2>
      {links.length === 0 && <div className="empty">Nothing yet. Add the logo folder, brand colours, or their Instagram page.</div>}
      {links.map((l) => (
        <div className="row" key={l.id}>
          <a href={l.url} target="_blank" rel="noopener noreferrer">{l.title}<span className="muted">{[site(l.url), l.who && `added by ${l.who}`].filter(Boolean).join(" · ")}</span></a>
          {(can(user, "clients") || l.created_by === user.id) && (
            <form action={removeClientLink}>
              <Hidden id={l.id} />
              <ConfirmButton className="linkbtn" message={`Remove "${l.title}" from this list? The file itself stays where it is.`}>Remove</ConfirmButton>
            </form>
          )}
        </div>
      ))}
      {error && <div className="msg err" style={{ marginTop: 14 }}>That is not a web address. Copy it from the top of your browser, for example https://drive.google.com/…</div>}
      <form action={addClientLink} key={links.length} style={{ marginTop: 16 }}>
        <input type="hidden" name="client_id" value={client.id} />
        <div className="grid2">
          <div className="fld">
            <label htmlFor="link_title">Name</label>
            <input id="link_title" name="title" type="text" maxLength={80} placeholder="e.g. Logo folder" />
          </div>
          <div className="fld">
            <label htmlFor="link_url">Link</label>
            <input id="link_url" name="url" type="text" required maxLength={2000} placeholder="https://" autoComplete="off" />
          </div>
        </div>
        <div className="acts">
          <button className="btn-sm btn-white">Add link</button>
          <span className="muted">Everyone who works for this client sees it, so no passwords here.</span>
        </div>
      </form>
    </div>
  );
}
