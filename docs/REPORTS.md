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

`note` is the reporter's; `target_user_id` is the reported account. With no wine, look at that account's name and photo in `profiles`, and its wines.

## A complaint about a shared wine that comes by email

Ban the account that shared it first (Authentication > Users > the account > Ban user), for long enough to decide, so nothing is cleaned up while you do: while an account is banned, the guest account clean-up and the moved-photo clean-up leave it, and any guest whose wines it took, alone. Then go on as below.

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

Don't download, copy or forward it, and open it no more than you must. **Delete no file and no account.**

1. Suspend the account.
2. Move every file concerned (wine photo, profile photo, share card) within its bucket to a new folder `held-` plus a long random string. Storage > the file > Move. The old address can keep working from caches for about an hour, and the new one opens for anyone who has it, so keep the new paths in your own notes only.
3. Write the old text in the alert's email thread, never the new paths. Then clear text and delete rows as under "Do it", but delete no file: skip every step there that deletes one.
4. Report it to the [NCMEC CyberTipline](https://report.cybertip.org). What [18 U.S.C. 2258A](https://www.law.cornell.edu/uscode/text/18/2258A) asks (Matt took this as our answer on 2026-12-30; read by Claude, no lawyer has checked it, and state law was not looked at):
   - **What:** apparent child sexual abuse images, and the related crimes the law lists, once we actually know of them. We don't have to scan or monitor.
   - **How fast:** as soon as reasonably possible. Do it the same day.
   - **Keep:** everything in the report, and files that give it context, for 1 year after reporting, in a secure place that only people who need it can open. The `held-` folder in step 2 is not that place; the private one (#828) must be ready before launch.
   - After a real report, call a lawyer.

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
- **Delete an account:** its reports go with it, `reporter_id` too.
  1. Write the decision down, and answer every reporter (see "Finish").
  2. Suspend it and wait an hour, so nothing new is uploaded.
  3. In Storage, delete the folder named with the account ID in `avatars`, `wine-photos`, `ai-scan-uploads` and `share-cards`. Never use SQL: [the files stay behind](https://supabase.com/docs/guides/storage/management/delete-objects).
  4. Authentication > Users > the account > Delete user. Supabase [refuses while it owns files](https://supabase.com/docs/guides/auth/managing-user-data).

## Finish

- **Answer the reporter** from info@decantiwine.com (find `reporter_id` under Authentication > Users; a guest has no email, so note "no reply: guest"): "Thanks for your report. We reviewed it and took action", or "and found nothing against our rules". Don't say more about the other person.
- **Keep the decision:** reply in the alert's email thread with the date, the decision and why. Never put report details in this public repository.
