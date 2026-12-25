"use client";

import { useRef } from "react";

// A button that asks "are you sure?" first, on the page itself. Not with window.confirm: browsers inside other
// apps answer No to that without showing it, and then the button looks broken.
// In a form it submits after Yes. Outside a form, pass onYes.
export default function ConfirmButton({ message, className, children, yes = "Yes", onYes, disabled }) {
  const button = useRef(null);
  const box = useRef(null);
  const close = () => box.current.close();
  return (
    <>
      <button
        ref={button}
        className={className}
        disabled={disabled}
        onClick={(e) => {
          e.preventDefault();
          // Something required is still empty: the browser points at it, and there is nothing to ask yet.
          if (!onYes && !button.current.form.reportValidity()) return;
          box.current.showModal();
        }}
      >
        {children}
      </button>
      <dialog ref={box} className="ask" aria-label={message} onClick={(e) => e.target === box.current && close()}>
        <div className="ask-in">
          <p>{message}</p>
          <div className="ask-do">
            <button type="button" className="btn-sm btn-white" onClick={close}>No</button>
            <button
              type="button"
              className="btn-sm"
              onClick={() => {
                close();
                if (onYes) onYes();
                else button.current.form.requestSubmit(button.current);
              }}
            >
              {yes}
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}
