/** Match % from the taste engine. "?" means not enough info (never a made-up number). */
export default function Match({ s, big }) {
  if (!s) return <span className="match none" title="Not scored yet">…</span>;
  if (s.m == null) return <span className="match none" title="Not enough info yet: no theme matches and nothing similar rated">?</span>;
  const hue = s.m >= 80 ? "hi" : s.m >= 60 ? "mid" : "lo";
  return <span className={`match ${hue} ${big ? "big" : ""}`} title={(s.why || []).map((w) => `${w.text} (${w.how})`).join("\n")}>{s.m}%</span>;
}

const KIND = { love: "♥ Love", like: "Like", curious: "Curious", avoid: "Avoid", similar: "Similar", unlike: "Careful", info: "" };

/** "Why" list for the video window and Review. */
export function Why({ s, limit = 6 }) {
  if (!s) return null;
  return (
    <div className="why-list">
      {(s.why || []).slice(0, limit).map((w, i) => (
        <div key={i} className={`why-i ${w.kind}`}><b>{KIND[w.kind] ?? w.kind}</b><span>{w.text}</span><small>{w.how}</small></div>
      ))}
    </div>
  );
}
