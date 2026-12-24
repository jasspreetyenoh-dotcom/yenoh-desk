// On a lead made with the lead finder: what Google Maps says about the business right now.
// It is asked again each time and never saved, because Google does not allow saving it.
import { Suspense } from "react";
import { finderReady, leadPlace, placeNow } from "@/lib/finder";
import { GoogleMapsMark, SiteChip } from "@/components/GoogleMapsNote";

const mapLink = (placeId) => `https://www.google.com/maps/search/?api=1&query=business&query_place_id=${encodeURIComponent(placeId)}`;

async function Live({ placeId }) {
  const { place: p, error } = await placeNow(placeId);
  if (!p) {
    return (
      <>
        <p className="muted" style={{ marginBottom: 12 }}>{error}</p>
        <a className="btn-sm btn-white" href={mapLink(placeId)} target="_blank" rel="noopener noreferrer">Open on the map</a>
      </>
    );
  }
  return (
    <>
      <div className="lead-wrap" style={{ marginBottom: 12 }}>
        <b>{p.name}</b>
        {p.phone && <div>{p.phone}</div>}
        <div className="muted">{[p.type, p.rating ? `${p.rating} stars (${p.ratings})` : ""].filter(Boolean).join(" · ")}</div>
        {p.address && <div className="muted">{p.address}</div>}
        <div className="chips" style={{ marginTop: 6 }}>
          <SiteChip site={p.site} />
          {p.closed && <span className="chip red">{p.closed}</span>}
        </div>
      </div>
      <div className="acts">
        {p.digits && <a className="btn-sm" href={`tel:+${p.digits}`}>Call</a>}
        {p.digits && <a className="btn-sm btn-white" href={`https://wa.me/${p.digits}`} target="_blank" rel="noopener noreferrer">WhatsApp</a>}
        {p.website && <a className="btn-sm btn-white" href={p.website} target="_blank" rel="noopener noreferrer nofollow">{p.site === "own" ? "Website" : "Their page"}</a>}
        <a className="btn-sm btn-white" href={p.maps || mapLink(placeId)} target="_blank" rel="noopener noreferrer">Map</a>
      </div>
    </>
  );
}

export default async function GooglePlace({ lead, show }) {
  const place = await leadPlace(lead.id);
  if (!place) return null;
  // Shown by itself only while there is no other way to reach them, because every look-up is counted.
  const open = finderReady() && (show || (lead.stage === "new" && !lead.phone));
  return (
    <div className="card" id="google">
      <div className="find-head"><h2>On the map</h2><GoogleMapsMark /></div>
      {open ? (
        <Suspense fallback={<p className="muted">Asking Google…</p>}><Live placeId={place.place_id} /></Suspense>
      ) : (
        <div className="acts">
          {finderReady() && <a className="btn-sm btn-white" href={`/leads/${lead.id}?maps=1#google`}>Show phone and address</a>}
          <a className="btn-sm btn-white" href={mapLink(place.place_id)} target="_blank" rel="noopener noreferrer">Open on the map</a>
        </div>
      )}
      <p className="muted" style={{ marginTop: 12 }}>
        Google does not let us save these details. When you speak to them, ask for their name and number and write them under Edit details.
      </p>
    </div>
  );
}
