---
name: humanize-readme
description: >-
  Rewrite or draft READMEs and documentation so they read like a human developer
  wrote them. Use this skill whenever the user asks to humanize a README, make
  documentation sound less like AI, or write a natural-sounding README.
---

# Humanize README & Documentation

When writing or editing a `README.md` or user-facing documentation, write like a developer explaining their own project directly to another person. Follow these rules strictly:

## 1. Zero Em Dashes (`—`)
- Never use em dashes (`—`) to splice clauses together, add dramatic pauses, or separate labels in headings, tables, list items, or `<summary>` tags.
- Use normal punctuation instead: periods, commas, parentheses `(like this)`, or colons `:`.

## 2. No "It Doesn't Do X, It Does Y" Framing
- Never define the project by what it *isn't* or *doesn't do* before saying what it *does*.
- Eliminate negative-first contrast patterns such as:
  - *"There are no cloud accounts, no subscriptions, and no X. Everything lives on Y."*
  - *"App doesn't do X. You bring your own Y."*
  - *"Built as X rather than Y."*
  - *"Audio is never routed through X. Instead, Y pulls directly from Z."*
  - *"That protocol is not a black box: it is fully documented."*
  - *"What makes X different is..."*
- State what the software actually does directly in positive, concrete terms.

## 3. Unpack Semicolon-Stuffed Feature Paragraphs
- Do not cram 8–12 features into a single dense paragraph stitched together with semicolons (`;`) and participial clauses (*"grouping X from Y, with Z skipping unchanged files..."*).
- Break dense paragraphs into 2–3 short, conversational paragraphs or clean bullet points.

## 4. Cut AI Buzzwords and Stiff Passive Voice
- Replace passive or corporate phrasing (*"Android is still served by the APKs"*, *"can be surfaced to the owner"*, *"brokers who is playing"*, *"so mistyped queries still land"*) with plain, active language (*"grab the APK from releases"*, *"the owner can review and approve"*, *"coordinates playback"*).
- Cut essay-style filler sentences like *"The most valuable input is user feedback."*

## 5. Preserve Structure, Links, and Regional Spelling
- Keep all existing badges, anchor links, tables, code blocks, and screenshots intact.
- Match the author's regional spelling (e.g., British English `licence`, `catalogue`, `favourites` vs. US English).

## Verification
Before finishing any README edit:
1. Search the file for `—` (U+2014) and confirm zero occurrences remain.
2. Scan every paragraph opener for negative-first framing (*"There is no..."*, *"X doesn't..."*, *"Unlike..."*, *"Rather than..."*) and rewrite directly.
