-- The public share-cards bucket had no size limit and accepted any file type,
-- so any signed-in account could host any file at a public Decanti URL (#407).
-- The app uploads one thing here: the PNG from renderShareWineCard
-- (src/lib/wineShare.ts), at most 1080x1920.
-- Measured in Chromium: 0.25 MB for an ordinary story card, 0.45 MB with long
-- text, 0.78 MB with the whole card covered in random text, and 1.24 MB for an
-- emoji-filled 1080x1920 card (QA). 5 MB is about 4 times that worst case. A
-- refused upload falls back to the plain share page.
-- Existing files are not touched; the limits apply to new uploads.
update storage.buckets
set file_size_limit = 5242880,
    allowed_mime_types = array['image/png']
where id = 'share-cards';
