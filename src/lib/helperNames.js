// Hides the names Desk knows, before text goes to Google. It is not perfect: a name with several spelling mistakes, or in
// other letters (Hindi, Punjabi), is not recognised and goes along as it was typed. No database here, so the tests can use it.

const words = (t) => [...t.matchAll(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu)].map((m) => ({ w: plain(m[0]), from: m.index, to: m.index + m[0].length }));
const plain = (t) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

// Too small to find a name with.
const SMALL = new Set("a an and at by co da de di do for from in is it ji ka ke ki ko la ltd llp me my mr mrs ms ne no of on or our par pe pvt se so the to us we wala wale wali with".split(" "));
// Words about the work, which are also in some names ("Social Media Hub").
const WORK = new Set((
  "ad ads app banner blog brand branding brochure campaign caption card content copy creative design designer designs developer edit editing editor email flyer graphic " +
  "image insta instagram facebook youtube google logo marketing media menu page photo photos post poster posters posts print product reel reels script seo shoot social " +
  "story stories thumbnail video videos web website work task tasks client clients person people team manager sales service services meeting call invoice owner admin test tests"
).split(" "));
// Everyday words that are in many names ("Corner Cafe", "Smile Dental Care"). Alone they are no reason to hide anything.
const EVERYDAY = new Set([...WORK, ...(
  "academy bakery bank beauty boutique builders cafe car care center centre city classes clinic coaching coffee college company construction dental dentist digital doctor " +
  "electronics enterprises events fashion finance fitness food foods furniture garden group gym health home homes hospital hotel house hub institute interior interiors jewellers " +
  "jewellery jewelers kitchen lab life living market mart medical mobile motors music office online organic park pharmacy pizza play point property real estate resort restaurant " +
  "salon school security shop smart solutions spa sports store stores studio studios style sweet sweets systems tech technologies textiles tour tours toys trade traders travel " +
  "travels tuition tutor wedding weddings world yoga " +
  "add best big blue book bright build check clean corner daily day dream early easy family fast festival final first free fresh friend friends gift give gold golden good " +
  "great green happy high king kids last late light little long love make more morning month need new next night normal old one open pink plan power prime pure queen quick red " +
  "royal second send short show silver simple small smile special spring star stars start summer sun super think time today tomorrow top true urgent want water week white winter year young " +
  "monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december diwali holi lohri eid christmas"
).split(" ")]);

// How many letters are wrong, up to 3. Two letters the wrong way round count as one.
function mistakes(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 3;
  let older = [], old = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(old[j] + 1, row[j - 1] + 1, old[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], older[j - 2] + 1);
    }
    [older, old] = [old, row];
  }
  return Math.min(3, old[b.length]);
}

// names: [{ code: "[CLIENT5]", name: "Sharma Sweets" }]. Gives a function that finds them in a text:
// [{ from, to, codes, sure }]. sure is false when only everyday words fit ("the gym banner" with a client Iron Gym).
export function nameFinder(names) {
  const all = names.map((n) => ({ code: n.code, parts: words(n.name).map((x) => x.w) }));
  const by = new Map();
  for (const n of all) for (const p of n.parts) by.set(p, (by.get(p) ?? new Set()).add(n));
  const who = (w) => {
    if (by.has(w)) return by.get(w);
    if (w.length < 5 || EVERYDAY.has(w)) return null;
    const near = [...by.keys()].filter((p) => p.length >= 5 && !EVERYDAY.has(p) && mistakes(w, p) <= (Math.min(w.length, p.length) >= 8 ? 2 : 1));
    return near.length ? new Set(near.flatMap((p) => [...by.get(p)])) : null;
  };
  const telling = (w) => w.length >= 3 && !SMALL.has(w) && !EVERYDAY.has(w);

  return (text) => {
    const t = words(text), found = [];
    for (let i = 0; i < t.length; i++) {
      let fits = SMALL.has(t[i].w) ? null : who(t[i].w), end = i, needed = i;
      if (!fits) continue;
      // As many words as belong to the same name.
      while (end + 1 < t.length && /^[ &.'’-]{1,3}$/.test(text.slice(t[end].to, t[end + 1].from))) {
        const more = who(t[end + 1].w), both = more && [...fits].filter((n) => more.has(n));
        if (!both?.length) break;
        end++;
        if (telling(t[end].w) || both.length < fits.size) needed = end; // it says which one is meant
        fits = new Set(both);
      }
      const whole = [...fits].filter((n) => n.parts.length === end - i + 1), said = t.slice(i, end + 1).map((x) => x.w).filter((w) => !SMALL.has(w));
      const clear = said.some(telling);
      if (whole.length) fits = new Set(whole);
      // "sharma reel": with half a name, an everyday word at the end is more likely about the work.
      else if (clear) end = needed;
      // "smile dental" is clear too: two words of one name, and not just "social media".
      const sure = clear || (said.length > 1 && (whole.length > 0 || said.some((w) => !WORK.has(w))));
      found.push({ from: t[i].from, to: t[end].to, codes: [...fits].map((n) => n.code), sure });
      i = end;
    }
    return found;
  };
}
