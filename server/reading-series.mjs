// Group explicit volume/chapter markers and conventional numbered comic releases.
// Avoid treating years or numbers inside prose-book titles as volume numbers.
export function readingSeries(title, kind) {
  const cleaned=title.replace(/\s*\[[^\]]*\]/g,'').replace(/\s*\([^)]*\)/g,'').trim();
  const explicit=cleaned.match(/^(.*?)\s+(?:vol(?:ume)?\.?|v|book|chapter|ch\.?|issue|#)\s*(\d+(?:\.\d+)?)(?:\b|\s|$)/i);
  const numbered=kind!=='book' ? cleaned.match(/^(.*?)\s+(\d{1,4}(?:\.\d+)?)(?:\s*[-–:].*)?$/) : null;
  const m=explicit||numbered;
  return m&&m[1].trim() ? {seriesTitle:m[1].trim(),seriesOrder:Number(m[2])} : {seriesTitle:title,seriesOrder:0};
}
