# Reports from users

**Who is told:** the owner, by an email to info@decantiwine.com. **How fast:** read it and act within 24 hours.

At most one email goes out per 15-minute window, so a later report in that window gets none of its own. Each time, read every open report (no decision yet), not only the one in the email, and look again once the window has ended and before you finish.

## Read a report

In Supabase, SQL Editor:

```sql
select r.*, w.name, w.winery, w.notes, w.purchased_at, w.photo_urls
from public.user_reports r left join public.wines w on w.id = r.wine_id
where r.created_at > now() - interval '7 days' order by r.created_at desc;
```

If either account is deleted, the report moves to "Kept after a deletion" below. Look there too.

`note` is the reporter's; `target_user_id` is the reported account. With no wine, look at that account's name and photo in `profiles`, and its wines.

## A complaint about a shared wine that comes by email

Ban the account that shared it first (Authentication > Users > the account > Ban user), for long enough to decide, so nothing is cleaned up while you do: while an account is banned, the guest account clean-up and the moved-photo clean-up leave it, and any guest whose wines it took, alone. Then go on as below.

## Kept after a deletion

When either account of a report is deleted, the report is kept for 90 days from that day, then deleted by the daily clean-up. Kept are the report, the account's name and profile photo, and the reported wine's name, winery, notes, place and photos. A report about the account itself keeps the same of all its wines. `wine_removed` is true when the report was about a wine, not the account, and that wine is no longer there. Nothing else of the account is. Only Matt opens it, as with `evidence`; no AI session does.

Open ones, in Supabase, SQL Editor:

```sql
select h.*, (select jsonb_object_agg(s.state, s.files) from (
  select f.state, count(*) as files from private.report_hold_files f where f.held_as = any (h.files) group by 1) s) as photos
from private.report_holds h order by h.reported_at desc;
```

- **Photos** are in Storage > `report-holds`, under the names in `files`. Each is stored once, also when several reports are about it. `waiting` in `photos`: not copied yet, so the original is still at its public address. The daily clean-up tries again, and deletes the original anyway once the account has been gone for about 8 days.
- **Deleting an account from the dashboard** keeps the report. To keep what it is about too, run step 3 of "Delete an account" first.
- **Done with it early:** `update private.report_holds set delete_after = now() where report_id = 'THE REPORT ID';` The next daily clean-up deletes it, with the photos that no other report needs.
- **The law or the police need it:** `update private.report_holds set legal = true, delete_after = reported_at + interval '1 year' where report_id = 'THE REPORT ID';` The clean-up then leaves it alone, also after that day. To end it, set `legal = false` and `delete_after = now()`. For sexual content involving a child, follow the next section as well.

## Proposal for Matt to confirm: what each reason leads to

Nothing here is decided yet.

| Reason | Usual step | Repeated or serious |
|---|---|---|
| Spam | Remove the text or photo | Suspend |
| Harassment | Remove it, suspend for 7 days | Delete the account |
| Hate or threats, sexual content | Remove it, suspend the same day | Delete the account |
| Something else | Decide from the note | As above |

Nothing wrong: change nothing. Someone in danger: contact the police first.

## Anything sexual about a child

Don't download, copy or forward it, and open it no more than you must. **Delete no file and no account by hand** before step 8.

1. Suspend the account (under "Do it").
2. Straight away, hold its files as evidence, and take the ones concerned off their public address: "Hold evidence" below. Do this before you clear any text: the record it keeps is a copy of the rows as they are at that moment.
   - **Check for a linked account.** Wines can move from a guest into an account, which copies their photos. In the SQL Editor:

     ```sql
     select guest_id, account_id from private.guest_photo_moves
     where guest_id = 'ACCOUNT ID' or account_id = 'ACCOUNT ID';
     ```

     For each other ID it shows, look in Storage > `wine-photos` for the same photo under that ID: same wine folder, same file name. Don't open or preview it. Add it to both `extra` and `remove`, and run again.
3. An hour later, run it again without `remove`. An open app can still upload for about an hour after the suspension.
   - **A new file stays public, and the run still answers `"ok": true`.** So check for new files yourself. In Storage, look in the folder named with the account ID in `avatars`, `wine-photos`, `share-cards` and `ai-scan-uploads`, and in the folders inside it, for anything added or changed since your first run. A file replaced under the same name, such as the profile photo, may keep its old added date, so go by the last modified date too. Don't open or preview a file.
   - To remove one from public view, run step 2 again with it in `remove`, written as its bucket, folders and file name. It is moved into `evidence`, not deleted.
4. Once a run has answered `"ok": true`, or named only `missing` files, clear text and delete rows as under "Do it", but skip every step there that deletes a file. To take another file down, run step 2 again with it in `remove`.
5. Report it to the [NCMEC CyberTipline](https://report.cybertip.org). What [18 U.S.C. 2258A](https://www.law.cornell.edu/uscode/text/18/2258A) asks (Matt took this as our answer on 2026-12-30; read by Claude, no lawyer has checked it, and state law was not looked at):
   - **What:** apparent child sexual abuse images, and the related crimes the law lists, once we actually know of them. We don't have to scan or monitor.
   - **How fast:** as soon as reasonably possible. Do it the same day.
   - **Keep:** everything in the report, and files that give it context, for 1 year after reporting, in a secure place that only people who need it can open. That is the `evidence` bucket.
   - After a real report, call a lawyer.
6. Run it once more with `"ncmec_reported_on": "YYYY-MM-DD"`, so the year counts from that day. Typed the wrong day? Run it again with the right one. The latest day counts, and a day too early never shortens the year.
7. Put a dated reminder in the owner to-do list for a year and a day after the NCMEC report. That list is public: write only "Reports: check the evidence bucket", with no report ID, name or reason.
8. To delete the account as well (leaving it suspended is fine too):
   1. Check that it has been suspended for at least an hour, so nothing new can arrive, and that steps 5 and 6 are done. Note the report ID: the report's row goes with the account, and the evidence folder has that name.
   2. Hold evidence once more, without `remove`. Go on only if it answers `"ok": true`, or `"run_again": false` with only `missing` files.
   3. Follow "Delete an account" under "Do it", all of it. You can now delete the account's folder in each of the four buckets whole, without listing any file: a copy of everything in them is in `evidence`. Delete nothing in `evidence` itself.
   4. A friend's card or a photo in another account's folder doesn't go with the account. Take those down with `extra` and `remove` (below), before or after.

## Hold evidence

**Use it only for** sexual content involving a child, and for what police ask us in writing to preserve. Everything else follows the table above: holding more means more personal data to guard.

**Who may open it:** only Matt, and his Supabase login has two-factor sign-in on. Nobody else, unless this file names them. Anyone with access to the Supabase project, and anything holding its server key, could technically read it, so give out neither. No AI session lists or opens what is in the `evidence` bucket, or is given the function's secret.

**What it does:** the `hold-evidence` function copies every file in the account's folders (`avatars`, `wine-photos`, `share-cards`, `ai-scan-uploads`) and every photo its wines name to a private bucket, one folder per report. Nobody downloads or opens a file: to check that a copy is whole, the function asks Storage for its first byte, and the answer says how long it is. An original you take down is not deleted but moved into the same private folder. It keeps a record of the report, profile, wines, shares, email and sign-up time, which stays when the account or its rows are deleted.

**Run it:** Supabase > Edge Functions > `hold-evidence` > Test. Method POST, a header `x-evidence-secret` with the secret from your password manager, and this body:

```json
{
  "report_id": "THE REPORT ID FROM THE ALERT",
  "remove": ["wine-photos/ACCOUNT ID/WINE ID/PHOTO ID.jpg"],
  "extra": ["share-cards/FRIEND ID/SHARE ID.png"]
}
```

- `remove` (optional): the originals to take down. Each goes only after its copy is confirmed by its real size. A file is written as its bucket and path: what follows `/public/` in its address, up to any `?`. For a wine photo that is in `photo_urls` in the query above.
- `extra` (optional): files outside the account's folders, such as a card a friend shared of the wine (the query under "Shared links" finds them). To take one down, put it in `remove` as well. The same goes for a photo in another account's folder.
- Police asked, and nobody reported the account: first add a row in Table Editor > `user_reports`, with the account as `target_user_id`, a test account as `reporter_id` and `other` as the reason, and use its ID.

**Read the answer.** It holds counts only. Which files they are is in the newest file in `evidence` > report ID > `results`.

| In the answer | Meaning | Do |
|---|---|---|
| `"ok": true` | Everything is held, and everything in `remove` is gone | Nothing |
| `"run_again": true` | Something isn't held, checked or removed yet. Nothing was lost by it | Run the same again. It goes on where it stopped and never overwrites what is held. After three times, leave the original and ask Claude, with the answer only |
| `missing` | Gone before it could be copied, for example because the person deleted it. Or, rarely, it was replaced just as it was being copied, so the run can't say which version the copy is: that copy stays in the report's folder but isn't counted as held. Running it again changes neither | Write it down for the NCMEC report, and say that a copy may exist |
| `extra_not_found` | A path in `extra` names no file | Check it for a typing mistake |
| `not_removed`, without `run_again` | A path in `remove` that isn't a held file of this account, or isn't in `extra` too | Check the path |
| `"error": "Unauthorized"` | The secret is missing or wrong. Nothing was done | Check the header's name, `x-evidence-secret`, and copy the secret again from your password manager. Still refused: ask Claude, without pasting the secret |
| `"error": "Stopped: there is no such report..."` | The report ID is wrong, or the account was deleted before anything was held. Nothing was done | Check the ID against the alert. If it is right, don't run it again: look under "Kept after a deletion", and set `legal` there straight away. Write down for the NCMEC report that any other files were gone |
| `"error": "Stopped: ..."`, anything else | One step failed. What was already held stays held, and no original went without a confirmed copy | Run the same again. After three times, ask Claude, with the answer only |
| Any other `"error"` | The body has a mistake, and the text says where. Nothing was done | Correct it and run it again |
| No answer, or an error about time or resources, after about two and a half minutes | It was cut off. What was already held stays held, and no original went without a confirmed copy | Run the same again: it goes on where it stopped. After three times, ask Claude |

A removed file's public address can still answer from caches for about an hour.

**How long:** the newest file in `records` has the day in `keep_until`: a year after the NCMEC report, or after the user's report if none was sent. After that day, delete the report's folder in Storage > `evidence`, unless police or NCMEC have asked us to keep it. Nothing deletes it by itself.

**How this fits the law's "secure" and the NIST Cybersecurity Framework, in plain terms:** a written procedure (this page), as few people as possible, storage that Supabase encrypts, and a record of each hold. We don't claim to be certified or compliant.

## Do it

- **Shared links, first** (before renaming; friends can share the wine too):

  ```sql
  select 'wine_shares' as t, id, user_id, image_path from public.wine_shares where wine_name = 'NAME'
  union all
  select 'top_list_shares', id, user_id, null from public.top_list_shares l
  where exists (select 1 from jsonb_array_elements(l.items) i where i->>'name' = 'NAME');
  ```

  Double any apostrophe in NAME. A wine with the same name in an unrelated account also matches: act only on rows whose `user_id` is the reported account or a friend of it who shared this wine. For each of those, delete the `image_path` file in `share-cards`, then the row.
- **Remove a wine's text:** Table Editor > `wines`, clear `notes` and `purchased_at`. If the name or winery is the problem, make it "Removed", and delete the rows in `notifications` whose `payload` holds the wine's ID.
- **Remove a wine's photo:** Storage > `wine-photos` > account ID > wine ID, delete the files, then set the wine's `photo_urls` to `{}`. Phones can show their copy a while longer.
- **Remove a name or profile photo:** Table Editor > `profiles`, set `display_name` to "Removed" and `avatar_url` to NULL. Delete the files in Storage > `avatars` > account ID. Delete the account's `wine_shares` and `top_list_shares` rows, and its `share-cards` folder: they can carry the name or photo.
- **Suspend:** Authentication > Users > the account > Ban user, and set the days. An open app can work for about another hour. Friends still see the cellar, so remove the content too.
- **Delete an account:** its reports leave `user_reports` with it, and are kept for 90 days ("Kept after a deletion").
  1. Write the decision down, and answer every reporter (see "Finish").
  2. Suspend it and wait an hour, so nothing new is uploaded.
  3. Keep what its reports are about: in the SQL Editor, run `select public.report_hold_save('ACCOUNT ID'); select jsonb_array_length(public.report_hold_start('ACCOUNT ID'));`. The last number says how many photos still have to be copied. Above 0: the daily clean-up copies them, so run it again the next day, and go on at 0.
  4. In Storage, delete the folder named with the account ID in `avatars`, `wine-photos`, `ai-scan-uploads` and `share-cards`. Never use SQL: [the files stay behind](https://supabase.com/docs/guides/storage/management/delete-objects).
  5. Authentication > Users > the account > Delete user. Supabase [refuses while it owns files](https://supabase.com/docs/guides/auth/managing-user-data).

## Finish

- **Answer the reporter** from info@decantiwine.com (find `reporter_id` under Authentication > Users; a guest has no email, so note "no reply: guest"): "Thanks for your report. We reviewed it and took action", or "and found nothing against our rules". Don't say more about the other person.
- **Keep the decision:** reply in the alert's email thread with the date, the decision and why. Never put report details in this public repository.
