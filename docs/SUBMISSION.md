# Submission kit (owner actions)

These steps need the account owner. Nothing here has been posted or submitted by the build agent.

## 1. Demo video (target 170 seconds, hard limit 3 minutes)

Record the live site in a private window, light mode, desktop width. Read numbers only as they appear on screen: the study republishes every 15 minutes, so they may differ from the examples in brackets.

| Time | Action | Say |
|---|---|---|
| 0–20s | Open **Guess the listing**. Pick the tallest bar, reveal. | "Here is a real Solana token, name hidden. Where did CoinGecko list it? Most people pick the biggest spike. Look where the listing actually was." |
| 20–50s | Home page. Read the headline and the four numbers. | Read the headline exactly as shown [35 of 45 tokens had fewer buying wallets the day after]. "The typical token lost [176] buying wallets." |
| 50–70s | Scroll to **Yet the buyers changed**. | "But the buyers were mostly different wallets. For [28 of 35] tokens that lost buyers, most day-after buyers had not bought the day before." |
| 70–95s | Type a ticker in the top-bar search. Open the result. | "You can look up any recent token and get its own answer: did the rush come before the listing?" |
| 95–125s | On the token page, click the change, then **Show the working**. Open one Solana Explorer link. | "Every number shows how it was worked out, the time range and the CoinGecko endpoint, and sample trades are checked on Solana mainnet. Wallets, not people." |
| 125–150s | Full report. Show **Was listing day unusual?** Tick **Remove the five most-traded tokens**. | "Same tokens, three days earlier: almost no change. Then I change the rules and watch the result move." |
| 150–170s | Show the **Left out** tab, open **Quote or embed**, then **Copy a link to these settings**. | "Every token we left out has a reason. The link reproduces this exact report, so a journalist can cite it." |

End on the home headline with the CoinGecko credit visible. Upload to YouTube, Loom or X so anyone with the link can watch.

## 2. X post (check the numbers against the live headline before posting)

> When CoinGecko lists a Solana token, has the buying rush already happened?
>
> In our latest study, [35 of 45] tokens had fewer buying wallets the day after listing than the day before, and for [34 of 45] the busiest hour came before the listing. But the buyers afterwards were mostly new wallets.
>
> Look up any token, check every number down to the Solana transaction, and re-run the study with your own rules:
>
> [live link]
>
> Built for Long Tail with @coingecko_api and @superteam

## 3. Submit on Superteam Earn

Listing: https://superteam.fun/earn/listing/long-tail-analytics-data-and-media-with-coingecko-data

- Live app link, public repo https://github.com/miwas1/listed, video link, X post link.
- Deadline: 15 Dec 2026, 23:59 UTC (16 Dec, 00:59 Lagos). Aim to submit several hours early.

## 4. Final checks before submitting

- [ ] Open the live link signed out, on a second device.
- [ ] Follow one Solana Explorer link from a token page.
- [ ] Search a ticker from the top bar and open the result.
- [ ] Numbers in the video and the X post match the live headline at the time of posting.
- [ ] README shows the video link.
- [ ] `git log -p | grep -c "CG-"` shows only the fake fixture keys.
