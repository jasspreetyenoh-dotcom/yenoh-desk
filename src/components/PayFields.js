"use client";

import { useState } from "react";

// How someone is paid, with the amount only when there is one. kinds: { salary: "Salary, every month", … }
export function KindAmount({ kinds, monthly, kind: first, amount }) {
  const [kind, setKind] = useState(first);
  return (
    <>
      <div className="fld">
        <label htmlFor="kind">How they are paid</label>
        <select id="kind" name="kind" value={kind} onChange={(e) => setKind(e.target.value)}>
          {Object.entries(kinds).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </select>
      </div>
      <div className="fld">
        {monthly.includes(kind) ? (
          <>
            <label htmlFor="amount">Amount for one month ₹</label>
            <input
              id="amount" name="amount" type="text" inputMode="numeric" required maxLength={12} defaultValue={amount || ""} placeholder="18000"
              autoComplete="off" pattern="[₹\s]*[1-9][0-9,\s]*" title="Whole rupees, like 18000"
            />
          </>
        ) : (
          <p className="muted" style={{ paddingTop: 24 }}>{kind === "work" ? "You add each finished work and its price later." : "They stay off the pay list."}</p>
        )}
      </div>
    </>
  );
}

// How it was paid, and the payment number, which only cash does not have.
export function MethodRef({ methods, children }) {
  const [method, setMethod] = useState(methods[0]);
  const cash = method === "Cash";
  return (
    <>
      <div className="grid2">
        <div className="fld">
          <label htmlFor="method">Paid by</label>
          <select id="method" name="method" value={method} onChange={(e) => setMethod(e.target.value)}>{methods.map((m) => <option key={m}>{m}</option>)}</select>
        </div>
        {children}
      </div>
      {!cash && (
        <div className="fld">
          <label htmlFor="ref">Payment number (your {method === "UPI" ? "UPI app" : "bank"} shows it after paying, often called UTR)</label>
          <input
            id="ref" name="ref" type="text" required maxLength={60} autoComplete="off" placeholder="412345678901"
            pattern="\s*[A-Za-z0-9\/_\-](\s*[A-Za-z0-9\/_\-]){5,39}\s*" title="6 or more letters and numbers"
          />
        </div>
      )}
    </>
  );
}
