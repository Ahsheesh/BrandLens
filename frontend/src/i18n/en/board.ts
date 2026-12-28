// Recommendation list. Translated in hi/board.ts and mr/board.ts. Action titles, steps, effort words and gap findings reuse the
// translated `dashboard.*` keys.
// - {title} is a card's action title, {status} a status name.
export const board = {

  // Statuses (a card's saved column)

  // Filter bar

  // Phones: the filters become swipeable lanes, and a card's status a "Move to…" sheet
  // The card's status chip on phones; starts with the visible {status} (label in name).

  // "How this works" strip at the top of the module (collapsible; remembered per browser)

  // Cap line (Analytical view only): more suggestions were found than are shown. {n} shown, {total} found.

  // Drafting failed for this run (the scores were saved). {error} is a short server message.

  // Loading skeleton

  // Cards: plain language first, numbers behind the details switch.
  // The points show in the Analytical view; everyone else gets "a lot / a fair bit / a little".
  // The tips below show only in the Analytical view.
  // Metrics v2: gains measured from what competitors get in these answers.
  "effort.hour": "About an hour",
  "effort.halfDay": "Half a day",
  "effort.days": "A day or two",
  "effort.week": "A week or more",
  // "Evidence" names the row for screen readers; the meter and its tip show in the Analytical view only.
  // Technical details (only with the Analytical view on).
  // {p} priority, {delta} points, {conf} confidence (0–1), {effort} the 1/3/5/8 effort number.
  // The card's "Why" when no real customer question is available: the gap in plain words.
  // {n} is "about 1 in N" (the N), {ai} an AI assistant, {example} a question style, {rank} a position.
  "finding.presenceNone": "AI assistants don't mention you when people ask about your kind of business.",
  "finding.presenceFew": "AI assistants mention you in only about 1 in {n} answers about your kind of business.",
  "finding.presenceSome": "AI assistants often leave you out of answers about your kind of business.",
  "finding.providerNone": "{ai} never mentions you.",
  "finding.providerFew": "{ai} mentions you in only about 1 in {n} of its answers.",
  "finding.providerSome": "{ai} often leaves you out.",
  "finding.intentNone": "AI assistants never mention you for questions like {example}.",
  "finding.intentFew": "AI assistants mention you in only about 1 in {n} answers to questions like {example}.",
  "finding.intentSome": "AI assistants often leave you out for questions like {example}.",
  "finding.intentGenericNone": "For one kind of customer question, AI assistants never mention you.",
  "finding.intentGenericFew": "For one kind of customer question, AI assistants mention you in only about 1 in {n} answers.",
  "finding.intentGenericSome": "For one kind of customer question, AI assistants often leave you out.",
  "finding.prominence": "AI assistants mention you, but usually around number {rank} in their list.",
  "finding.prominenceLow": "AI assistants mention you, but usually not first in their list.",
  "finding.competitiveMost": "When you both come up, AI assistants usually put {competitor} ahead of you.",
  "finding.competitiveOften": "When you both come up, AI assistants often put {competitor} ahead of you.",
  "finding.representation": "Some AI answers describe your business inaccurately.",
  "finding.fact": "AI tells customers something wrong about you: {fact}.",
  "finding.representationBoth": "Some AI answers describe your business inaccurately, and different assistants contradict each other.",
  "finding.representationMixed": "AI assistants describe your business inconsistently.",
  "finding.source": "Several AI answers use a web page that names a rival but not you.",
  "finding.unknown": "Something is limiting how visible you are to AI assistants.",

  // Screen-reader announcements

  // Save / load feedback
  "toast.saveFailed": "Couldn't save that change — it was undone.",

  // Empty states

  // ---------------------------------------------------------------------------------------------
  // Campaign Studio (PRD §11.5 / AC-10), a guided four-step flow. {channel} a channel name,
  // {when} a relative time, {n}/{limit}/{i} numbers, {by} a provider/model id, {error} a server
  // message, {tag} a hashtag, {phrase} the exact words an issue is about.
  // ---------------------------------------------------------------------------------------------

  // Recommendation card
  "campaign.back": "Fixes",
  "campaign.for": "For your fix: {title}",
  "campaign.loading": "Fetching your post",
  "campaign.notFound": "This post isn’t here any more",
  "campaign.notFoundBody": "It was probably deleted. Pick a fix and write a new one.",
  "campaign.created": "Written {when}",
  "campaign.delete": "Delete this post",
  "campaign.deleteAsk": "Delete this post?",
  "campaign.deleteConfirm": "Its words, pictures and sending history go with it. Anything already posted stays up. This can’t be undone.",
  "campaign.cancel": "Cancel",
  "campaign.keep": "Keep it",
  "campaign.retry": "Try again",
  "campaign.error.generic": "That didn’t go through. Try again in a moment.",
  "campaign.trace": "Gap: {type}",
  "campaign.status.generating": "Being written",
  "campaign.status.ready": "Waiting for your look",
  "campaign.status.approved": "Ready to send",
  "campaign.status.published": "Posted",
  "campaign.status.partially_published": "Partly posted",
  "campaign.status.failed": "Didn’t go out",
  "campaign.badge.templateCopy": "Words from a template, no AI",
  "campaign.badge.draftedBy": "Words drafted by {by}",
  "campaign.badge.templateImage": "Template picture",
  "campaign.badge.images": "Pictures by {by}",
  "campaign.step.review": "Look",
  "campaign.step.where": "Choose",
  "campaign.step.publish": "Send",
  "campaign.step.results": "Results",
  "campaign.title.posts": "Here’s your post. Change anything you like.",
  "campaign.title.send": "Here’s what will happen",
  "campaign.title.posted_one": "Posted to {n} place",
  "campaign.title.posted_other": "Posted to {n} places",
  "campaign.title.none": "That didn’t go out",
  "campaign.title.ready": "Your post is ready for you to send",
  "campaign.tabs": "Where this post goes",
  "campaign.tab.website": "Website",
  "campaign.dock.on": "will be sent",
  "campaign.dock.off": "switched off",
  "campaign.dock.fix": "needs a fix",
  "campaign.dock.ask": "not connected yet",
  "campaign.app.facebook": "Facebook",
  "campaign.app.x": "X",
  "campaign.app.google": "Google",
  "campaign.app.sandbox": "Practice",
  "campaign.app.export": "Download",
  "campaign.phone.prev": "Previous post",
  "campaign.phone.next": "Next post",
  "campaign.phone.tip": "Press the words or the picture to change them.",
  "campaign.wall.places_one": "place to send it to",
  "campaign.wall.places_other": "places to send it to",
  "campaign.wall.leaves": "It leaves the wall once it’s sent.",
  "campaign.bar.label": "Next step",
  "campaign.bar.fix": "{channel} has something to fix. Fix it or switch it off.",
  "campaign.bar.connect": "{channel} isn’t connected. Choose what to do.",
  "campaign.bar.show": "Show me",
  "campaign.bar.seeResults": "See what went out",
  "campaign.bar.toPublish": "Looks good",
  "campaign.bar.change": "Change something",
  "campaign.bar.postMore": "Send it somewhere else",
  "campaign.bar.done": "Back to fixes",
  "campaign.generating.title": "Writing your post",
  "campaign.generating.body": "Usually under a minute. You can leave; it carries on without you.",
  "campaign.gen.copy": "Writing the words",
  "campaign.gen.images": "Making the pictures",
  "campaign.gen.imagesN": "Making picture {i} of {n}",
  "campaign.gen.saving": "Checking every claim",
  "campaign.failedBody": "The post didn’t get written",
  "campaign.failedNext": "Nothing was sent or lost. Ask for it again.",
  "campaign.retryCreate": "Write it again",
  "campaign.preview.noImage": "No picture yet",
  "campaign.preview.justNow": "Just now",
  "campaign.preview.now": "now",
  "campaign.preview.fbLike": "Like",
  "campaign.preview.fbComment": "Comment",
  "campaign.preview.fbShare": "Share",
  "campaign.preview.liPage": "Company page",
  "campaign.preview.liRepost": "Repost",
  "campaign.preview.liSend": "Send",
  "campaign.preview.igFormat": "Instagram picture shape",
  "campaign.preview.igLink": "Instagram doesn’t make links in captions clickable. Put yours in your bio.",
  "campaign.preview.waTime": "10:30",
  "campaign.preview.waStatus": "Your status",
  "campaign.preview.gbpUpdate": "Update on Google",
  "campaign.preview.gbpCta": "Learn more",
  "campaign.preview.sandbox": "Practice post. Nothing goes anywhere.",
  "campaign.preview.export": "Your copy to download and post yourself",
  "campaign.format.square": "Square",
  "campaign.format.portrait": "Tall",
  "campaign.format.landscape": "Wide",
  "campaign.format.story": "Story",
  "campaign.format.gbp": "Google size",
  "campaign.editor.label": "Words for {channel}",
  "campaign.editor.on": "Send to {channel}",
  "campaign.editor.text": "Words",
  "campaign.editor.count": "{n} / {limit}",
  "campaign.editor.countOnly": "{n} characters",
  "campaign.editor.countHint": "The count covers words, hashtags and link together.",
  "campaign.editor.countHintX": "X counts every link as 23 characters and each emoji as 2.",
  "campaign.editor.hashtags": "Hashtags",
  "campaign.editor.tagPlaceholder": "Add one, press Enter",
  "campaign.editor.removeTag": "Remove #{tag}",
  "campaign.editor.more": "Link and picture description",
  "campaign.editor.link": "Link",
  "campaign.editor.alt": "What the picture shows",
  "campaign.editor.altPlaceholder": "Read aloud to people who can’t see it",
  "campaign.editor.advice": "Worth a look",
  "campaign.save.saving": "Saving",
  "campaign.save.saved": "Saved",
  "campaign.save.error": "Not saved. Keep typing to try again.",
  "campaign.reapprove": "You already said yes to this. Change anything and it counts as new until you send again.",
  "campaign.issues.title_one": "Fix {n} thing before this can go",
  "campaign.issues.title_other": "Fix {n} things before this can go",
  "campaign.issue.claim": "We can’t back up “{phrase}” from what you’ve told us. Take it out or change it.",
  "campaign.issue.hashtagClaim": "We can’t back up the claim in {phrase}.",
  "campaign.issue.tooManyTags": "Too many hashtags. This app takes {n} at most.",
  "campaign.issue.noTags": "This app doesn’t use hashtags.",
  "campaign.issue.empty": "There are no words yet.",
  "campaign.issue.overLimit": "Too long. {limit} characters is the most, hashtags and link included.",
  "campaign.issue.placeholder": "Something in [brackets] still needs your own detail.",
  "campaign.issue.competitor": "You name {phrase}. Stick to facts if you compare.",
  "campaign.issue.removedTag": "We dropped {phrase}: we couldn’t back up its claim.",
  "campaign.issue.shortened": "We cut it to fit {limit} characters. Check it still reads well.",
  "campaign.issue.other": "Something here needs another look. Change the words and we’ll check again.",
  "campaign.issue.removePhrase": "Take it out",
  "campaign.issue.removePhraseLabel": "Take “{phrase}” out of the words",
  "campaign.issue.removeTag": "Remove hashtag",
  "campaign.image.title": "Picture",
  "campaign.image.usePicture": "Use this picture on {channel}: {picture}",
  "campaign.image.regenerate": "New picture",
  "campaign.image.working": "Making it",
  "campaign.image.format": "Picture shape",
  "campaign.image.words": "Words on the picture",
  "campaign.image.putWords": "Put them on",
  "campaign.image.claim": "We can’t back up “{phrase}”, so it can’t go on the picture. Try other words.",
  "campaign.image.look": "Change the look",
  "campaign.image.prompt": "What should it show?",
  "campaign.image.promptPlaceholder": "Evening street stall, warm light",
  "campaign.image.style": "Look",
  "campaign.image.style.warm": "Warm",
  "campaign.image.style.minimal": "Plain",
  "campaign.image.style.festive": "Festive",
  "campaign.image.style.photo": "Like a photo",
  "campaign.image.note": "AI draws only the scene. We set the words on top, so they stay readable.",
  "campaign.web.intro": "AI reads websites and profiles more than posts. Copy each piece to where it says.",
  "campaign.web.none": "This one has no text for your website.",
  "campaign.web.titleField": "Title",
  "campaign.web.body": "Text",
  "campaign.web.copy": "Copy text",
  "campaign.web.jsonld": "Code for search engines",
  "campaign.web.copyJsonld": "Copy code",
  "campaign.web.jsonldHint": "Paste it inside a <script type=\"application/ld+json\"> tag on your questions page.",
  "campaign.web.where.social_post": "Post it on any other account you have.",
  "campaign.web.where.article": "Add it to your website as a new page. Keep the headings.",
  "campaign.web.where.faq": "Put these on a questions page on your website, with the code below.",
  "campaign.web.where.profile_copy": "Use it as your description on Google, Instagram and directory listings.",
  "campaign.web.where.video_script": "Read it out in a short video, under a minute.",
  "campaign.web.where.review_request": "Send it to happy customers, or print the QR code for your counter.",
  "campaign.web.where.listing": "Paste it into directory listings like Google or Justdial.",
  "campaign.web.where.outreach_email": "Send it from your own email to the writer or site you want.",
  "campaign.web.where.community_answer": "Answer with it where people ask, and say you’re the owner.",
  "campaign.web.where.other": "Copy it to wherever your customers read about you.",
  "campaign.kind.social_post": "Post",
  "campaign.kind.article": "Article",
  "campaign.kind.faq": "Questions and answers",
  "campaign.kind.profile_copy": "Profile text",
  "campaign.kind.video_script": "Video script",
  "campaign.kind.review_request": "Asking for reviews",
  "campaign.kind.listing": "Listing text",
  "campaign.kind.outreach_email": "Email to a writer",
  "campaign.kind.community_answer": "Answer for a forum",
  "campaign.copied": "Copied",
  "campaign.copyFailed": "Couldn’t copy",
  "campaign.mode.connected": "Connected",
  "campaign.mode.export_only": "Not connected",
  "campaign.mode.disabled": "Turned off",
  "campaign.where.post": "Posts publicly as {name}.",
  "campaign.where.postChannel": "Posts publicly on your {channel}.",
  "campaign.where.notConnected": "{channel} isn’t connected yet.",
  "campaign.where.simulate": "A practice run. Nothing goes anywhere.",
  "campaign.where.share": "Opens WhatsApp with this ready. You pick the chat and send.",
  "campaign.where.download": "Goes in your download, words and pictures.",
  "campaign.where.off": "Won’t be sent.",
  "campaign.where.offUnconnected": "{channel} isn’t connected. Switch on to choose how to post.",
  "campaign.where.exportLine": "You’ll post it yourself. Here’s what you need.",
  "campaign.where.getPicture": "Download picture",
  "campaign.where.quota": "{n} posts left this month.",
  "campaign.where.chars": "{n} characters",
  "campaign.where.withImage": "With picture",
  "campaign.where.noImage": "Words only",
  "campaign.where.connect": "Connect {channel}",
  "campaign.where.exportInstead": "I’ll post it myself",
  "campaign.where.connectInstead": "Connect instead",
  "campaign.where.chosen_one": "Going to {n} place",
  "campaign.where.chosen_other": "Going to {n} places",
  "campaign.where.noneChosen": "Switch on at least one place.",
  "campaign.channels.error": "We couldn’t check your connected accounts.",
  "campaign.block.disabled": "Switched off on this server.",
  "campaign.block.no_variant": "There’s no post for this app.",
  "campaign.block.variant_off": "Switched off.",
  "campaign.block.has_issues": "Something in the words needs fixing first.",
  "campaign.block.no_quota": "No posts left this month.",
  "campaign.block.not_approved": "Not approved yet.",
  "campaign.effect.post": "Posts publicly on {channel}.",
  "campaign.effect.unconnected": "Goes in your download. You post it.",
  "campaign.effect.simulate": "Practice. Nothing goes anywhere.",
  "campaign.effect.share": "Gets a WhatsApp message ready. You tap send.",
  "campaign.effect.download": "Goes in your download.",
  "campaign.effect.off": "Switched off.",
  "campaign.publish.notYet": "Holding the button approves exactly these words and pictures, then sends them.",
  "campaign.publish.approvedAt": "You approved this {when}.",
  "campaign.publish.nothing": "Nothing to send. Go back and switch something on.",
  "campaign.publish.hold": "Press and hold",
  "campaign.publish.again": "Press once more to send",
  "campaign.publish.post": "Looks good, post it",
  "campaign.publish.prepare": "Looks good, get it ready",
  "campaign.publish.working": "Sending",
  "campaign.publish.progressN": "Sending {i} of {n}. Keep this open.",
  "campaign.publish.allBlocked": "None of these can go right now. Each one says why.",
  "campaign.publish.wontSend": "Won’t be sent.",
  "campaign.publish.someBlocked_one": "{n} won’t be sent. The rest will.",
  "campaign.publish.someBlocked_other": "{n} won’t be sent. The rest will.",
  "campaign.publish.tokenAhead": "You’ll be asked for the posting password for {names}.",
  "campaign.progress.approving": "Noting your yes",
  "campaign.progress.waiting": "Waiting",
  "campaign.progress.working": "Sending",
  "campaign.progress.done": "Done",
  "campaign.progress.failed": "Didn’t go",
  "campaign.progress.skipped": "Skipped",
  "campaign.token.title": "Posting password",
  "campaign.token.hint": "Whoever runs this for you set it. It stays in this tab only. If there isn’t one, leave this empty: you can still practise, download and use WhatsApp.",
  "campaign.token.hintDetail": "This is the server’s ADMIN_TOKEN, sent as X-Admin-Token.",
  "campaign.token.label": "Password",
  "campaign.token.submit": "Continue",
  "campaign.token.rejected": "That password didn’t work. Try again.",
  "campaign.token.unset": "Posting to your accounts is switched off here. You can still download your post or use WhatsApp.",
  "campaign.token.unsetDetail": "The server has no ADMIN_TOKEN set. Set it in the backend .env to post to real accounts.",
  "campaign.outcome.published": "Posted",
  "campaign.outcome.failed": "Failed",
  "campaign.outcome.exported": "Ready for you",
  "campaign.outcome.blocked": "Not sent",
  "campaign.result.view": "See the post",
  "campaign.result.openWa": "Open WhatsApp",
  "campaign.result.retry": "Try again",
  "campaign.result.retryToken": "Enter password and try again",
  "campaign.result.connect": "Connect {channel}",
  "campaign.result.kind.posted": "Posted",
  "campaign.result.kind.practice": "Practice run",
  "campaign.result.kind.whatsapp": "Waiting for you to send",
  "campaign.result.kind.whatsappOpened": "Opened in WhatsApp",
  "campaign.result.kind.exported": "Ready to download",
  "campaign.result.kind.unconnected": "Yours to post",
  "campaign.result.kind.failed": "Didn’t go",
  "campaign.result.kind.blocked": "Not sent",
  "campaign.result.line.posted": "It’s live on {channel}.",
  "campaign.result.line.postedNoLink": "It’s live. The app didn’t give us a link.",
  "campaign.result.line.practice": "Nothing was posted. This was practice.",
  "campaign.result.line.whatsapp": "Open it, pick the chat and tap send.",
  "campaign.result.line.whatsappOpened": "Tap send there if you haven’t yet.",
  "campaign.result.line.exported": "It’s in your download.",
  "campaign.result.line.unconnected": "{channel} isn’t connected, so it’s in your download for you to post.",
  "campaign.result.line.refused": "{channel} didn’t accept it. Try again.",
  "campaign.result.block.token_unset": "Posting is switched off here. You can still download it.",
  "campaign.result.block.token_missing": "The posting password was missing or wrong.",
  "campaign.result.block.not_approved": "It changed after you approved it. Trying again approves it first.",
  "campaign.result.block.not_connected": "{channel} isn’t connected.",
  "campaign.result.block.switched_off": "This post was switched off.",
  "campaign.result.block.other": "Try again in a moment.",
  "campaign.result.why": "Server said: {error}",
  "campaign.results.none": "Nothing has been sent yet.",
  "campaign.results.download": "Download everything",
  "campaign.results.next": "Now give it a few days",
  "campaign.results.nextBody": "Check again then and see whether AI’s answers changed. They may not.",
  "campaign.log.title": "Every try, newest first",
  "campaign.log.intro": "Each try is kept, whether it went or not.",
  "campaign.log.empty": "Nothing sent yet.",
  "campaign.log.open": "See post",
  "campaign.log.openWa": "Open WhatsApp",
  "campaign.toast.createFailed": "Couldn’t start writing. Try again.",
  "campaign.toast.createFailedWhy": "Couldn’t start writing: {error}",
  "campaign.toast.regenFailed": "Couldn’t make a new picture. Try again.",
  "campaign.toast.publishedSome_one": "{n} didn’t go. See why below.",
  "campaign.toast.publishedSome_other": "{n} didn’t go. See why below.",
  "campaign.toast.deleted": "Post deleted.",
  "campaign.trend.legend": "Post published",
  "campaign.trend.marker": "Published: {headline} ({date})",

  // Page frame

  // Status, in plain words

  // Honest badges

  // Stepper + step headings. {n} this step's number, {total} how many steps.

  // Sticky action bar

  // Drafting

  // Step 1: channel tabs + previews

  // Image shapes

  // Editor

  // Issues, as plain sentences

  // Images

  // Website text (deliverables)

  // Step 2: where to post. Connection states in plain words.

  // Step 3: approve & publish

  // Posting password (the server's admin token). The *Detail strings show in the Analytical view only.

  // Step 4: results
  // Analytical view: the server's own message.

  // Toasts

  // Trend chart markers

  // "Your campaigns" strip (Recommendations)
  "campaigns.title": "Written for you",
  "campaigns.updated": "Updated {when}",
  "campaigns.noChannels": "No apps switched on",

};
