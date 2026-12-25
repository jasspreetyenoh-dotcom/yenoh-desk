// The frame around log in, forgot password, new password and first setup.
import "./auth.css";
import { fmtDate, nowTime, today } from "@/lib/time";

const STEPS = ["Check in", "Do the work", "Send for review"];

export default function AuthPage({ title, sub, children }) {
  const hour = Number(nowTime().slice(0, 2));
  const hello = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  return (
    <main className="auth">
      <section className="auth-side">
        <div>
          <p className="auth-day">{fmtDate(today(), { weekday: "long", day: "numeric", month: "long" })}</p>
          <p className="auth-hello">{hello}, team.</p>
        </div>
        <div className="auth-art" aria-hidden="true">
          <svg viewBox="0 0 100 100">
            <path pathLength="1" d="M20 22 C24 30, 40 55, 46 66 C50 73, 51 80, 50 86" />
            <path pathLength="1" d="M46 66 C58 50, 68 34, 76 20" />
            <path pathLength="1" d="M70 18 L78 19 L76 30" />
          </svg>
          {STEPS.map((s, i) => <span key={s} className="auth-note"><b>{i + 1}</b>{s}</span>)}
        </div>
      </section>
      <section className="auth-main">
        <div className="auth-box">
          <div className="brand">
            <img src="/yenoh-logo.png" alt="Yenoh" />
            <span className="mark">Desk</span>
          </div>
          <h1>{title}</h1>
          {sub && <p className="sub">{sub}</p>}
          {children}
        </div>
      </section>
    </main>
  );
}
