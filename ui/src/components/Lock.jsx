import { useEffect, useRef, useState } from "react";
import { api } from "../api";

/** Full-screen PIN gate. Hides the app (and the embedded browser) until the PIN is entered. */
export default function Lock({ onUnlock }) {
  const [pin, setPin] = useState("");
  const [bad, setBad] = useState(false);
  const box = useRef(null);
  useEffect(() => { box.current?.focus(); }, []);
  const tryPin = async (p) => {
    const r = await api.post("/api/pin/check", { pin: p });
    if (r.ok) onUnlock();
    else { setBad(true); setPin(""); setTimeout(() => setBad(false), 600); }
  };
  const press = (d) => {
    const p = (pin + d).slice(0, 8);
    setPin(p);
    if (p.length >= 4) api.post("/api/pin/check", { pin: p }).then((r) => r.ok && onUnlock());
  };
  return (
    <div className="lock" onClick={() => box.current?.focus()}>
      <div className="lock-glow" />
      <div className={`lock-card ${bad ? "shake" : ""}`}>
        <img src="./logo.png" alt="" className="lock-logo" draggable={false} />
        <b>Afterhours is locked</b>
        <div className="lock-dots">{Array.from({ length: Math.max(4, pin.length) }, (_, i) => <i key={i} className={i < pin.length ? "on" : ""} />)}</div>
        <input ref={box} className="lock-in" type="password" inputMode="numeric" value={pin} autoFocus
          onChange={(e) => { const p = e.target.value.replace(/\D/g, "").slice(0, 8); setPin(p); if (p.length >= 4) api.post("/api/pin/check", { pin: p }).then((r) => r.ok && onUnlock()); }}
          onKeyDown={(e) => e.key === "Enter" && tryPin(pin)} />
        <div className="lock-pad">
          {[1, 2, 3, 4, 5, 6, 7, 8, 9, "", 0, "⌫"].map((k, i) => k === "" ? <span key={i} /> : (
            <button key={i} onClick={() => (k === "⌫" ? setPin(pin.slice(0, -1)) : press(String(k)))}>{k}</button>
          ))}
        </div>
      </div>
    </div>
  );
}
