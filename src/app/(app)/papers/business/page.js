import { requireOwner } from "@/lib/auth";
import { BUSINESS } from "@/lib/papers/kinds";
import { businessDetails } from "@/lib/papers/service";
import { saveBusinessDetails } from "@/app/paper-actions";
import { PageHead } from "@/components/ui";
import { PaperTabs } from "@/components/papers";

export const metadata = { title: "Business details · Yenoh Desk" };
const ERRORS = { upi: "That UPI ID does not look right. It looks like name@okaxis.", signature: "Use a PNG or JPG picture of your signature, smaller than 600 KB." };
const MONEY = ["bank", "account_name", "account", "ifsc", "upi"];

export default async function BusinessPage({ searchParams }) {
  const user = await requireOwner();
  const { saved, error } = await searchParams;
  const b = await businessDetails();
  const box = ([k, f]) => <div className="fld" key={k}><label htmlFor={k}>{f.label}</label><input id={k} name={k} type="text" maxLength={f.max} defaultValue={b[k]} autoComplete="off" /></div>;
  const all = Object.entries(BUSINESS);
  return (
    <>
      <PageHead title="Business" mark="details" sub="Printed on offer letters, proposals, agreements and invoices. Papers you already made do not change." />
      <PaperTabs on="/papers/business" user={user} />
      {saved && <div className="msg ok">Saved.</div>}
      {ERRORS[error] && <div className="msg err">{ERRORS[error]}</div>}
      <form action={saveBusinessDetails} className="card" style={{ maxWidth: 820 }}>
        <div className="paper-group"><h3>Yenoh</h3><div className="grid2">{all.filter(([k]) => !MONEY.includes(k)).map(box)}</div></div>
        <div className="paper-group"><h3>Your signature</h3>
          {b.signature && <img src={b.signature} alt="Your signature now" className="paper-sign" />}
          <div className="fld"><label htmlFor="signature">{b.signature ? "Change it" : "Picture of your signature"} (PNG with a clear background looks best)</label><input id="signature" name="signature" type="file" accept="image/png,image/jpeg,image/webp" /></div>
        </div>
        <div className="paper-group"><h3>Where clients pay (printed on every invoice)</h3><div className="grid2">{all.filter(([k]) => MONEY.includes(k)).map(box)}</div></div>
        <div className="paper-group"><h3>Invoice numbers</h3>
          <div className="fld" style={{ maxWidth: 260 }}><label htmlFor="next_invoice">Next invoice number, at least</label><input id="next_invoice" name="next_invoice" type="text" inputMode="numeric" pattern="[0-9]{1,7}" defaultValue={b.next_invoice} /><p className="muted">If your last invoice was 207, write 208. After that Desk counts by itself.</p></div>
        </div>
        <button className="btn-sm">Save</button>
      </form>
    </>
  );
}
