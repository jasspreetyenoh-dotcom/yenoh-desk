// Google asks for its name next to its results, written exactly like this and never translated,
// and for a link to its terms.
export function GoogleMapsMark() {
  return <span className="gmaps" translate="no">Google Maps</span>;
}

export function GoogleTerms() {
  return (
    <p className="muted" style={{ marginTop: 12 }}>
      This page uses Google Maps features.{" "}
      <a href="https://maps.google.com/help/terms_maps.html" target="_blank" rel="noopener noreferrer" style={{ textDecoration: "underline" }}>Google's terms</a> and{" "}
      <a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer" style={{ textDecoration: "underline" }}>privacy policy</a> apply.
    </p>
  );
}

// "Own website", "Only a social page" or "No website": the last two are good leads for a new website.
export function SiteChip({ site }) {
  if (site === "own") return null;
  return <span className="chip yellow">{site === "social" ? "No own website, only a page" : "No website"}</span>;
}
