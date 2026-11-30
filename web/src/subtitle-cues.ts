type Caption = { cue: VTTCue; start: number; end: number };

function cueAppearance(cue: VTTCue) {
  return JSON.stringify([cue.text, cue.vertical, cue.line, cue.lineAlign, cue.snapToLines,
    cue.position, cue.positionAlign, cue.size, cue.align, cue.region?.id]);
}

export function prepareSubtitleCues(track: TextTrack) {
  const captions: Caption[] = [];
  const previous = new Map<string, Caption>();

  // TextTrackCueList is live, and removing duplicates changes its contents.
  for (const entry of Array.from(track.cues ?? [])) {
    if (!('text' in entry)) continue;
    const cue = entry as VTTCue;
    // Some plain tracks are converted from ASS without removing its override tags.
    // Styled tracks still use Jellyfin's renderer and never reach this path.
    const text = cue.text.replace(/\{\\[^{}\r\n]*\}/g, '');
    if (!text.trim() || cue.endTime <= cue.startTime) {
      track.removeCue(cue);
      continue;
    }
    if (text !== cue.text) cue.text = text;
    const key = cueAppearance(cue);
    const prior = previous.get(key);
    if (prior && cue.startTime <= prior.end) {
      prior.end = Math.max(prior.end, cue.endTime);
      track.removeCue(cue);
      continue;
    }
    const caption = { cue, start: cue.startTime, end: cue.endTime };
    captions.push(caption);
    previous.set(key, caption);
  }

  return (offset: number) => {
    for (const { cue, start, end } of captions) {
      const shiftedEnd = end + offset;
      if (shiftedEnd <= 0) {
        if (cue.track === track) track.removeCue(cue);
        continue;
      }
      const shiftedStart = Math.max(0, start + offset);
      if (cue.startTime !== shiftedStart) cue.startTime = shiftedStart;
      if (cue.endTime !== shiftedEnd) cue.endTime = shiftedEnd;
      if (!cue.track) track.addCue(cue);
    }
  };
}
