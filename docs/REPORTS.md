# Reports from users

**Who is told:** the owner, by an email to info@decantiwine.com. **How fast:** read it and act within 24 hours.

A report within 15 minutes of the one before it sends no email, so read every report from the last 7 days each time, and look again before you finish.

## Read a report

In Supabase, SQL Editor:

```sql
select r.*, w.name, w.winery, w.notes, w.purchased_at, w.photo_urls
from public.user_reports r left join public.wines w on w.id = r.wine_id
where r.created_at > now() - interval '7 days' order by r.created_at desc;
```

`note` is the reporter's; `target_user_id` is the reported account. With no wine, look at that account's name and photo in `profiles`, and its wines.

## What each reason can lead to

| Reason | Usual step | Repeated or serious |
|---|---|---|
| Spam | Remove the text or photo | Suspend |
| Harassment | Remove it, suspend for 7 days | Delete the account |
| Hate or threats, sexual content | Remove it, suspend the same day | Delete the account |
| Something else | Decide from the note | As above |

Nothing wrong: change nothing. Someone in danger, or anything sexual about a child: suspend, delete nothing, and contact the police or [NCMEC](https://report.cybertip.org) first.

## Do it

- **Remove a wine's text:** Table Editor > `wines`, clear `notes` and `purchased_at`. If the name is the problem, make it "Removed".
- **Remove a wine's photo:** Storage > `wine-photos` > account ID > wine ID, delete the files, then set the wine's `photo_urls` to `{}`. Phones can show their copy a while longer.
- **Shared by link too:** in `wine_shares`, find it by `user_id`. Delete the file at its `image_path` in `share-cards`, then the row.
- **Suspend:** Authentication > Users > the account > Ban user, and set the days. An open app can work for about another hour. Friends still see the cellar, so remove the content too.
- **Delete an account:** its reports go with it, so write the decision down first.
  1. Suspend it and wait an hour, so nothing new is uploaded.
  2. In Storage, delete the folder named with the account ID in `avatars`, `wine-photos`, `ai-scan-uploads` and `share-cards`. Never use SQL: [the files stay behind](https://supabase.com/docs/guides/storage/management/delete-objects).
  3. Authentication > Users > the account > Delete user. Supabase [refuses while it owns files](https://supabase.com/docs/guides/auth/managing-user-data).

## Finish

- **Answer the reporter** from info@decantiwine.com (find `reporter_id` under Authentication > Users): "Thanks for your report. We reviewed it and took action", or "and found nothing against our rules". Don't say more about the other person.
- **Keep the decision:** reply in the alert's email thread with the date, the decision and why. Never put report details in this public repository.
