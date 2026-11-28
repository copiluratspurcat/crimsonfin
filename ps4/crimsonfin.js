// CrimsonFin gateway integration for the jtplay plugin host.
const origin = "__CRIMSONFIN_GATEWAY__";
const itemId = /^[a-f0-9]{32}$|^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const captionCodecs = new Set(["ass", "ssa", "srt", "subrip", "webvtt", "vtt", "mov_text", "ttml"]);
const prefix = origin + "/";

function request(path, session, body) {
  const headers = { Accept: "application/json" };
  if (session) headers.Cookie = session;
  if (body) headers["Content-Type"] = "application/json";
  const options = { headers, redirect: false, timeout: 12 };
  return body ? http.post(origin + path, JSON.stringify(body), options) : http.get(origin + path, options);
}

let login;
function signIn() {
  const username = settings.get("username").trim();
  const password = settings.get("password");
  if (!username || !password) throw new Error("Enter your CrimsonFin username and password in Settings.");
  if (login && login.username === username && login.password === password) return login.cookie;
  const response = request("/api/auth/login", null, { username, password });
  if (response.status === 401) throw new Error("CrimsonFin rejected your username or password.");
  if (response.status === 429) throw new Error("Too many sign-in attempts. Try again later.");
  const cookie = /^cf_session=[a-zA-Z0-9%_-]+/.exec(response.headers["set-cookie"] || "");
  if (!response.ok || !cookie) throw new Error("CrimsonFin sign-in is unavailable.");
  login = { username, password, cookie: cookie[0] };
  return login.cookie;
}

function get(path) {
  let response = request(path, signIn());
  if (response.status === 401) {
    login = null;
    response = request(path, signIn());
  }
  if (!response.ok) throw new Error("Could not load CrimsonFin content (HTTP " + response.status + ").");
  return response.json();
}

function entry(item) {
  if (!itemId.test(item.Id)) return null;
  const episode = item.Type === "Episode";
  return {
    type: item.Type === "Series" ? "folder" : "video",
    id: item.Type === "Series" ? "show/" + item.Id : item.Id,
    name: episode && item.SeriesName
      ? item.SeriesName + " · " + (item.ParentIndexNumber != null && item.IndexNumber != null ? "S" + item.ParentIndexNumber + " E" + item.IndexNumber + " · " : "") + item.Name
      : item.Name,
    description: item.Overview || "",
    duration: item.RunTimeTicks ? item.RunTimeTicks / 10000000 : undefined
  };
}

function entries(result) {
  return (result.Items || []).map(entry).filter(Boolean);
}

return {
  name: "CrimsonFin",
  settings: [
    { key: "username", type: "text", label: "CrimsonFin username" },
    { key: "password", type: "text", secret: true, label: "CrimsonFin password",
      about: "Saved in this app’s settings on the console." },
    { key: "quality", label: "Streaming quality", default: "4000000", options: [
      { value: "2000000", label: "2 Mbps" }, { value: "4000000", label: "4 Mbps" }, { value: "8000000", label: "8 Mbps" }
    ] }
  ],
  discover() {
    return [{
      name: "CrimsonFin",
      icon: "🎬",
      detail: "Your Jellyfin library",
      browse(id, cursor) {
        if (id === "/") return [
          { id:"continue", type:"folder", name:"Continue Watching" },
          { id:"movie", type:"folder", name:"Movies" },
          { id:"series", type:"folder", name:"Shows" },
          { id:"favorite", type:"folder", name:"Favorites" }
        ];
        if (id === "continue") {
          const result = get("/api/continue");
          const seen = new Set();
          result.Items = (result.Items || []).filter(item => {
            const key = item.Type === "Episode" ? item.SeriesId || item.Id : item.Id;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
          });
          return entries(result);
        }
        if (id.startsWith("show/") && itemId.test(id.slice(5))) {
          return entries(get("/api/series/" + id.slice(5) + "/episodes"));
        }
        if (!["movie","series","favorite"].includes(id)) return [];
        const start = Math.max(0, Number(cursor) || 0);
        const path = "/api/library?type=" + (id === "favorite" ? "all&filter=favorite" : id);
        const result = get(path + "&start=" + start + "&limit=48");
        const page = entries(result);
        return { entries: page, next: page.length && start + 48 < result.TotalRecordCount ? start + 48 : undefined };
      },
      search(query) {
        const term = query.trim();
        return term.length >= 2 ? entries(get("/api/search?q=" + encodeURIComponent(term))) : [];
      },
      resolve(id) {
        if (!itemId.test(id)) throw new Error("Invalid CrimsonFin item.");
        const details = get("/api/items/" + id);
        const source = (details.MediaSources || [])[0];
        if (!source || !itemId.test(source.Id)) throw new Error("This title has no playable media source.");
        const bitrate = settings.get("quality");
        const video = prefix + "jellyfin/Videos/" + id;
        return {
          uri: video + "/master.m3u8?MediaSourceId=" + source.Id +
            "&VideoCodec=h264&AudioCodec=aac&SubtitleStreamIndex=-1&SubtitleMethod=External&MaxStreamingBitrate=" +
            (["2000000", "4000000", "8000000"].includes(bitrate) ? bitrate : "4000000"),
          headers: { Cookie: signIn() },
          subtitles: (source.MediaStreams || []).filter(track => track.Type === "Subtitle" &&
            Number.isInteger(track.Index) && track.Index >= 0 && track.Index < 1000 &&
            captionCodecs.has((track.Codec || "").toLowerCase())).map(track => ({
              uri: video + "/" + source.Id + "/Subtitles/" + track.Index + "/Stream.vtt",
              lang: track.Language,
              name: track.DisplayTitle
            }))
        };
      }
    }];
  }
};
