import { useEffect, useRef, useState } from "react";

/** A text box that saves on blur / Enter and is never reset while you're typing in it.
 *  Outside changes (another save, a background job) show up only when the box isn't focused. */
export default function EditText({ value, onSave, multi = false, className = "set-in", ...rest }) {
  const [val, setVal] = useState(value ?? "");
  const ref = useRef(null);
  useEffect(() => { if (document.activeElement !== ref.current) setVal(value ?? ""); }, [value]);
  const Tag = multi ? "textarea" : "input";
  return (
    <Tag ref={ref} className={className} value={val} {...rest}
      onChange={(e) => setVal(e.target.value)}
      onBlur={() => { if (String(val) !== String(value ?? "")) onSave(val); }}
      onKeyDown={(e) => {
        if (!multi && e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") { setVal(value ?? ""); setTimeout(() => ref.current?.blur()); }
      }} />
  );
}
