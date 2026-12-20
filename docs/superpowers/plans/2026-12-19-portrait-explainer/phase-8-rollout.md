# Switch the Reel path

[Overview](overview.md)

Select the explainer for new Reel jobs in backend/app/main.py after both render paths pass. Include the renderer revision in cache matching in backend/app/reel_video.py. Retain the existing retry, progress and fallback behavior. Record the engine that produced each result so a fallback cannot pass the parity test.

## Data

Cache identity includes the lesson revision and renderer revision. Keep the authenticated video, status and caption routes unchanged.

## Verification

Run the applicable [static checks](testing.md) before continuing. Check a stale cached Reel, a repeat request and a failed render. Play the successful MP4 in frontend/src/components/reel-player.tsx with captions on and off. Verify feed playback and seeking. Restore the previous engine selection to test rollback.
