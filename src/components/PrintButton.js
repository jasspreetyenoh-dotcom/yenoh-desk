"use client";

export default function PrintButton({ children }) {
  return <button type="button" className="btn-sm" onClick={() => window.print()}>{children}</button>;
}
