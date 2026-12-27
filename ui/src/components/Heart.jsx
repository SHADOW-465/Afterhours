import { Icon } from "./Icons";

/** Favourite toggle. Filled when on; pops when clicked. */
export default function Heart({ v, app, size = 18, className = "" }) {
  return (
    <button className={`heart ${v.favorite ? "on" : ""} ${className}`} title={v.favorite ? "Remove from favourites (F)" : "Add to favourites (F)"}
      onClick={(e) => { e.stopPropagation(); app.toggleFav(v); }} style={{ width: size + 14, height: size + 14 }}>
      <Icon n="heart" size={size} />
    </button>
  );
}
