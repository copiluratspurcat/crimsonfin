# Standalone English audio

Set DUB_AUDIO_CATALOG_URL in the gateway environment to the HTTPS URL of a catalog with direct audio downloads, and use the existing JELLYFIN_METADATA_API_KEY for the Jellyfin instance on loopback. The gateway must share the Jellyfin library paths and have write access under its configured MEDIA_MOVIE_DIRS and MEDIA_SERIES_DIRS.

A catalog response contains a tracks array. For example:

~~~json
{
  "tracks": [
    {
      "type": "Episode",
      "provider": "tvdb",
      "id": "1234567",
      "season": 1,
      "episode": 24,
      "language": "en",
      "videoDurationSeconds": 1437.216,
      "url": "/tracks/1234567.en.mka"
    }
  ]
}
~~~

Use a provider ID assigned to the **episode itself**, not to the series. Movie entries have type Movie and omit season and episode. Supported providers are imdb, tmdb and tvdb. Each entry must describe the audio for the exact cut of the video. The audio URL must be on the same HTTPS origin as the catalog and return the audio file directly. Share pages, redirects, video files and torrents are ineligible.

The gateway checks recent Jellyfin additions every 30 minutes and queues items opened in CrimsonFin for its next pass. It skips files with English audio already present, ambiguous catalog matches, and different durations. It uses ffprobe to confirm the download contains exactly one audio stream and has a matching duration, then saves a file named like Episode.English Dub.en.mka beside the original and asks Jellyfin to refresh the item. The English track is selectable in Audio once Jellyfin picks it up.
