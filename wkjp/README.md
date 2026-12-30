# wkjp

WaniKani listening practice: a single-page app that pulls vocabulary with the
user's WaniKani API token and speaks it with VOICEVOX. Runs on its own VM and
is reachable only through the private gateway.

| Piece | Owner |
| --- | --- |
| VM and first boot | `terraform/deployments/wkjp` through `deploy.yaml` |
| App and VOICEVOX | `wkjp/docker-compose.yaml` |
| The app itself | `wkjp/site/index.html` |
| `/vv/` proxy to VOICEVOX | `wkjp/nginx/default.conf` |
| ReazonSpeech for reading answers | `wkjp/asr/` (built on the VM) |
| Reconcile loop | `wkjp/bootstrap/` |
| Pronunciation check report | `wkjp/tools/rec-report.py` |
| Emoji for item pictures | `wkjp/tools/build-emoji.py` → `wkjp/site/emoji.json` |
| Anki words as known words | `wkjp/tools/anki-sync.py` + `wkjp/tools/systemd/` (on base-station) |
| Bunpro progress and reviews due | `wkjp/tools/bunpro-sync.py` + `wkjp/tools/systemd/` (on base-station) |
| Sentence audio for mined Anki cards | `wkjp/tools/sentence-audio.py` + `wkjp/tools/systemd/` (on base-station) |
| Backups of saved data | `wkjp/tools/wkjp-backup.py` + `wkjp/tools/systemd/` (on base-station) |
| GENKI lesson data for the Genki tab | `wkjp/tools/genki-sync.py` + `wkjp/tools/systemd/` (on base-station) |
| Anki and nijapanese time in the practice-time log | `wkjp/tools/time-sync.py` + `wkjp/tools/systemd/` (on base-station) |

## Backups

The VM is rebuilt from Git, but what the app saved on it isn't: picture
choices (`/opt/wkjp/pics`), practice-time logs (`stats`), mistake notebooks
(`notebook`), course progress and About me (`course`), the Anki word list (`anki`, also rebuilt by its sync), typed workbook answers and their grading (`genki/hw`; the rest of `genki` is sent again from base-station's `~/Documents/Nihongo/derived` and never in git, because it comes from the books) and
recordings (`rec`), and tutor lessons logged in the app (`genki/log`), and the immersion check's episodes (`immersion`). The Anthropic key
(`secrets`) is left out on purpose; make a new one in the Console.

- **Job:** `wkjp-backup` on base-station, nightly at 03:30 from a user timer
  (`Persistent=true`, so a missed night runs at the next boot). It copies the
  data over HTTPS (what nginx serves; recordings only when new) into
  `~/.cache/wkjp-backup/data`, then takes a restic snapshot.
- **Where:** `/mnt/backups/wkjp-restic`, the NFS export
  `192.168.10.9:/export/nfs/backups` (folder on the Proxmox host's
  `/srv/storage/prd/nfs`, separate from the VM's datastore but the same
  host). Encrypted with the password in
  `~/.config/wkjp-backup/restic-password`, which also needs a copy outside
  base-station.
- **Retention:** 14 daily, 8 weekly, 12 monthly (`restic forget --prune`).
- **Install:** restic in `~/.local/bin` (official release, checksum
  verified), `install -m755 wkjp/tools/wkjp-backup.py
  ~/.local/bin/wkjp-backup`, the two units in `~/.config/systemd/user`, then
  `systemctl --user enable --now wkjp-backup.timer`. The first run takes
  `--init` to create the repository.
- **Restore:**

  ```sh
  export RESTIC_REPOSITORY=/mnt/backups/wkjp-restic
  export RESTIC_PASSWORD_FILE=~/.config/wkjp-backup/restic-password
  restic snapshots
  restic restore latest --target /tmp/wkjp-restore
  # the tree is under /tmp/wkjp-restore/home/<user>/.cache/wkjp-backup/data:
  # copy pics/ stats/ anki/ rec/ immersion/ (and genki/hw/, genki/log/) into /opt/wkjp/ on the VM, then
  # chown -R 101:101 /opt/wkjp/{pics,stats,anki,rec,genki,immersion}
  ```

  Tested 2026-11-07: the restored snapshot matched the staged copy (190
  files, 5 MB), `anki/known.json` and a recording matched the live server
  byte for byte, and `restic check` passed.
| TLS and private routing | `gateway/caddy/Caddyfile` |
| Portal entry | `gateway/homepage/services.yaml` |

## Notes

- **Look (教室, the classroom):** Today opens on a blackboard with the next
  thing to do and the date down its right edge; every other screen is ruled
  paper without boxes. The board follows how teachers use chalk: white for
  writing, yellow for the one thing that matters (the button, a goal met),
  blue and red for lines, never for text. A goal is a strip of squares, five
  minutes each.
  - **Type:** Japanese to study is in Klee One, a textbook face (教科書体)
    whose shapes are the handwritten ones; the interface is BIZ UDPGothic.
    Noto Emoji, cut down to the icons in use, draws them in the text colour:
    add a new icon to that font link's `text=` in `index.html`.
  - **Colour:** every colour is a `light-dark()` token in `:root`. The page
    follows the device, or Settings → Appearance. The seven skill colours on
    Levels were checked for colour blindness in the order they're listed;
    check again before changing one.
  - **Navigation:** a side rail from 960px, a top bar below that, and the
    bottom bar on phones.
- **Installable app (PWA):** `site/manifest.webmanifest` (standalone, the
  board-green theme, 192/512 icons and a maskable 512 rendered from
  `favicon.svg`) and `site/sw.js`. The service worker serves the app's own
  files network-first, so a deploy shows up on the next load, with the last
  copy as the fallback offline; the Google Fonts are cached once fetched.
  It never caches anything else: WaniKani, Claude, speech, recordings and
  the per-browser files (stats, notebook, course, pictures, Anki) always go
  to the network. nginx serves `sw.js` and the manifest with
  `Cache-Control: no-cache`. Install from the browser menu ("Install app",
  or "Add to Home Screen" on iOS); offline, the page opens but anything
  that needs the server waits for the connection.
- One secret, the Anthropic API key for Talk, kept on the VM and never sent
  to the browser (below). Server-side state is that, the pronunciation
  check recordings and picture choices. The WaniKani token and study stats
  live in the browser's localStorage, per origin, and API calls go straight
  from the browser to WaniKani.
- VOICEVOX is not published. nginx proxies an allowlist of endpoints under
  `/vv/` and drops the `Origin` header, which the engine would otherwise 403.
- Speech runs on base-station (192.168.1.18, `~/llm/local-compose.yaml`
  there) since 2026-11-07, because KBU's GPU kept overheating:
  - `/vv/` goes to VOICEVOX on base-station's CPU (port 50121, ~0.3 s a
    sentence) first. This VM's own engine (~10 s, too slow for Talk's
    read-aloud) is the backup.
  - `/stt/` goes to whisper.cpp on base-station's RTX 5070 Ti (port 8080,
    ~0.1 s a clip) first, with KBU's whisper.cpp as the backup.
  - nginx skips a server that doesn't connect for 30 s, and every response
    carries `X-Served-By` with the address that answered.
  - The VM is on another VLAN, so base-station needs the route
    `192.168.0.0/16 via 192.168.1.1` in its `Hibiscus` NetworkManager profile
    while ProtonVPN is up; without it base-station's replies go into the
    tunnel, nginx can't connect, and everything falls back.
  - Inter-VLAN flows (allowed on the router, which denies by default; not
    in Git): from the wkjp VM 192.168.201.20 to base-station 192.168.1.18
    TCP 11434 (Ollama), 8080 (Whisper) and 50121 (VOICEVOX), and to KBU
    192.168.1.201 TCP 8080 (the Whisper backup). base-station runs no host
    firewall (ufw is installed but disabled).
- The Talk tab chats with Claude by default (Settings → "Talk with"), through
  `/claude/v1/messages`. nginx forwards only that POST to
  `api.anthropic.com` (TLS verified) and adds the API key itself, so the
  browser never has it.
  - **Models:** Sonnet 5.5 by default; Opus 5.5 or Haiku 5.5 from Settings.
    Each reply is labelled with the model that wrote it. The hover glosses
    always use Haiku 5.5.
  - **Requests:** structured outputs (the same JSON schemas Ollama gets, all
    objects closed), effort `low` for replies and glosses and `medium` for
    the sentence check, and two cache points: one on the system prompt (the
    known-words list), so a new chat or dictionary word reuses it, and
    top-level `cache_control`, so the chat so far is read from cache too.
    Sonnet and Opus calls
    opt into server-side fallback (`fallbacks: "default"`).
  - **Fallback:** if Claude can't answer (no key, an error, a refusal),
    Ollama does, and the reply's label says why.
  - **The key:** `/opt/wkjp/secrets/claude.conf` on the VM, root-only, one
    line `set $claude_key "sk-ant-...";`. Without it `/claude/` answers 503.
    Use a key from its own Console workspace with a monthly spend limit:
    the site is LAN-only, but anyone who can reach it can spend from it.
    To install or change it, run this in your own terminal (not through
    Claude Code, so the key stays out of any transcript):

    ```sh
    read -rsp 'Anthropic API key: ' K; echo
    printf 'set $claude_key "%s";\n' "$K" | ssh <you>@192.168.201.20 \
      'sudo sh -c "umask 077; mkdir -p /opt/wkjp/secrets; cat > /opt/wkjp/secrets/claude.conf" &&
       cd /opt/wkjp/live && sudo docker compose exec -T app nginx -t &&
       sudo docker compose exec -T app nginx -s reload'
    unset K
    ```
- Ollama is the alternative and the fallback: `/llm/` proxies to Ollama on
  base-station (192.168.1.18:11434, `~/llm/local-compose.yaml` there). Only
  `/api/chat` and `/api/tags` pass. When both are unavailable, Talk shows
  both reasons and the rest of the app is unaffected.
- Each Talk reply gets a follow-up call that splits it into words with
  reading and meaning, for the hover/tap glosses. Kanji words not in the
  learned set get a dotted underline. Talk's hints and corrections, and the
  course's phrases, drill lines, hints and fixes, and the kanji in a
  workbook page's typed exercises and its grading, get the same glosses
  (`glossLater`, one Haiku call per text, cached for the page's life).
  Katakana words show their hiragana (worked out locally, `kataToHira`),
  for a learner still learning katakana. Clicking or tapping a word reads
  it aloud (`glossSay`): its reading when it has one, and the particles
  は and へ as わ and え.
- What the voice reads can differ from what's shown (`sayFix`): OpenJTalk,
  behind VOICEVOX, reads Xはいります/いりません as 入る after a noun
  (袋はいりません came out ふくろ はいりません), so a pause goes in after
  that は (not after には or では, where 入る is often meant).
- Playback speed is two sliders in Settings, in percent: Normal (🔊, 50-150%,
  default 100%) and Slow (🐢, 50-100%, default 60%). Both are absolute
  (`speedOf`); Slow no longer scales with Normal.
- Talk replies stream: the reply call to Claude asks for `stream: true`, and
  nginx passes the server-sent events straight through (`proxy_buffering off`
  on `/claude/`). The app reads the `reply` field out of the JSON as it's
  written (`jsonFieldPrefix`), shows it in the bubble, and hands each finished
  sentence to VOICEVOX at once (`talkSpeaker`), so speech starts after the
  first sentence rather than after the whole reply. The sentence check and
  glosses don't stream. An Ollama reply comes whole and is read the old way.
- **Live mode** (🗣 Live) is hands-free conversation:
  - It listens with the Reviews mic detector (room-relative threshold, level
    meter), ends the turn after a pause, transcribes it, sends it, reads the
    streamed reply aloud, then listens again.
  - **The pause** that ends a turn is a setting (Settings → Talk, and on a
    course step): 0.9, 1.5, 2.5 (default) or 4 s, or only when you press
    space or ⏹, for when you stop to think mid-sentence. It applies to Live
    mode and the course mic; Reviews keep their quick 0.8 s for single
    words. A turn waits up to 20 s for you to start.
  - The mic is off while the reply plays, so it doesn't hear itself.
  - Space while it speaks interrupts and listens; space while you talk ends
    your turn now; Esc, the button or leaving the tab stops it.
  - It reads replies aloud whatever "read aloud" says; that box is for
    typed messages.
- Words started in Anki count as known too:
  - **Sync:** `wkjp/tools/anki-sync.py` runs on base-station (Flatpak Anki)
    every 15 minutes from a user timer. It reads the collection without
    touching it (SQLite's backup API, or a copy of the files while Anki holds
    its exclusive lock), takes the notes in "Kaishi 1.5k" with a card past
    "new", and PUTs their Word, Word Reading and Word Meaning to
    `/anki/known.json` (`/opt/wkjp/anki` on the VM) when the list changed.
    For the Levels tab each word also carries its first review day (`d`),
    the day a card of it first reached a 21-day interval (`md`) and `mt: 1`
    when it's mature now, all from the review log; the summary then changes
    as words mature, so it's sent about once a day more than before.
    `unstarted` lists the main deck's notes with every card still new (not
    suspended), for the Levels tab's vocabulary check.
  - **Install** (on base-station, from a checkout):
    `install -Dm755 wkjp/tools/anki-sync.py ~/.local/bin/wkjp-anki-sync`,
    `install -Dm644 -t ~/.config/systemd/user wkjp/tools/systemd/*`, then
    `systemctl --user daemon-reload && systemctl --user enable --now
    wkjp-anki-sync.timer`. `wkjp-anki-sync --dry-run` shows what it found.
  - **All decks:** known words are every note started in any deck whose
    note type has a Word field (Kaishi's first, as it also gives Today's
    progress), not only Kaishi.
  - **Study decks:** the sync also reads study decks (`--study-deck`,
    default `GENKI,Post-1.5k`: the chapters the tutor assigns and the
    words mined with Yomitan; missing ones are skipped). Their notes that
    have been started but aren't mature yet (a card under 21 days; new and
    suspended ones not) go to wkjp as `study.working`, most recently
    studied first; a new card joins once it's started, and mature ones
    join the known words. Talk works one or two
    into most replies and asks questions that invite them, stories use
    several (outside the new-word share), and course drills put them in
    the lines and answers. Today shows how many are in progress.
  - **In the app:** `knownWords()` is the WaniKani learned words (newest
    level first) followed by the Anki ones WaniKani doesn't have. Talk's
    prompt (up to 1,500), its gloss underlines, and the dictionary's prompt
    (up to 3,000) and known-word check all use it. The listening Practice
    quiz and Reviews stay WaniKani-only. Settings → Vocabulary says how many
    came from Anki and when.
- **Bunpro progress:** `wkjp/tools/bunpro-sync.py` runs on base-station every
  hour from a user timer. It reads the grammar points started per JLPT level
  and the reviews due from Bunpro, and PUTs the counts to
  `/bunpro/status.json` (`/opt/wkjp/bunpro` on the VM, not backed up).
  - **In the app:** the counts replace the typed ones in Stories and on the
    Grammar card (`bpSyncLoad`; the boxes are read-only meanwhile), and Today
    gets a 文法 row with the reviews due as of the last sync. A sync more than
    a week old is ignored: the last counts stay and can be typed over.
  - **Install** (on base-station, from a checkout): copy the token from
    Bunpro's Settings → API into `~/.config/wkjp-bunpro/token` (folder 700,
    file 600; the script refuses a file others can read), then
    `install -Dm755 wkjp/tools/bunpro-sync.py ~/.local/bin/wkjp-bunpro-sync`,
    `install -Dm644 -t ~/.config/systemd/user
    wkjp/tools/systemd/wkjp-bunpro-sync.*`, `wkjp-bunpro-sync --dry-run` to
    check, and `systemctl --user daemon-reload && systemctl --user enable
    --now wkjp-bunpro-sync.timer`.
  - **Not an official API:** Bunpro [lets the
    community](https://community.bunpro.jp/t/164173) use its website's API,
    which can change without warning; routes are in
    [bunpro-community-api](https://github.com/cbullard-dev/bunpro-community-api).
    Signing in with the Settings token is an experimental workaround that may
    go away. Requests are throttled, so it makes two an hour and never
    retries. If an answer looks different the run fails (`journalctl --user
    -u wkjp-bunpro-sync`) and wkjp keeps the last counts.
  - **Token:** full access to the Bunpro account, so it stays on
    base-station; wkjp only gets counts.
  - **Test:** `python3 wkjp/tools/bunpro-sync-test.py`.
- **Sentence audio for mined cards:** words mined with Yomitan go into Anki
  (note type `Mined`: Word, Reading, Meaning, Sentence, Audio) with word
  audio only. `wkjp/tools/sentence-audio.py`, from a 5-minute user timer on
  base-station, reads each new Sentence with VOICEVOX (base-station first,
  the VM's as backup; voice 2, 四国めたん, as in the app; the はいりません
  fix applied) and appends the clip to the Audio field through AnkiConnect,
  so the back plays the word, then the sentence. It changes no fields or
  templates (a schema change would force a full AnkiWeb sync). Clips are
  `wkjp_sentence_<hash>.wav`, which also marks a note as done. Anki must be
  open; otherwise it waits for the next run. Install like the sync:
  `install -Dm755 wkjp/tools/sentence-audio.py ~/.local/bin/wkjp-sentence-audio`,
  the units, then `systemctl --user enable --now wkjp-sentence-audio.timer`.
  `--dry-run` lists what it would read.
- Talk's prompt lists up to 1,500 known words (above), plus, when
  Settings → "New words in Talk" is above 0% (default 15%), the nearest ~150
  unlearned WaniKani words to draw new words from. The model treats the
  percentage as a rough target. "Send automatically when I stop the mic" sends
  the transcription as soon as Whisper returns it.
- Talk's **Scene** picker turns the chat into a travel role-play:
  レストラン restaurant, 駅 station ticket office, ホテル hotel check-in,
  買い物 clothes shop, 道を聞く asking directions, 薬局 pharmacy, コンビニ
  convenience store (`SCENES`).
  - The other side speaks first: a fixed opening line, shown, spoken and
    kept in the system prompt (Claude's turns must start with the
    learner's). The prompt makes the model that person (staff use their set
    polite phrases, short sentences) and lists the learner's goals.
  - The reply schema has a `goals` field: the numbers of the goals reached
    so far. The app ticks them off in the checklist, ignoring out-of-range
    numbers. Outside a scene the prompt says to leave it empty.
  - **Finish & debrief** sends the transcript to the Talk model (medium
    effort): a summary, what went well, up to 4 "say it better" fixes (which
    go into the mistake notebook as Talk corrections) and useful phrases.
  - On a phone (≤520px) the message box takes its own row with the buttons
    under it, and the scene menu is capped to the screen width.
  - The scene is remembered (`S.talkScene`). New chat restarts it, and a
    reload shows the opening line without playing it. Live mode works in
    scenes too.
- Settings → "Grammar focus" (off, JLPT N5, N4 or N3) and "Grammar I'm
  working on" (a list such as `〜たい、〜てから`, e.g. from Bunpro) steer Talk:
  - Replies stay at that level and work a listed point into most replies,
    sometimes asking a question that invites the learner to use one. A
    `grammar` field in the reply schema names the point used, shown as
    `文法: 〜たい` under the reply.
  - The sentence check is told the focus: it names the grammar point behind
    a mistake, and says so when a listed point was used correctly.
  - Off (the default) keeps the old "keep grammar simple" prompt, and no
    `文法` tag shows.
- The Talk mic records in the browser and posts the clip to `/stt/`, proxied
  to whisper.cpp large-v3-turbo: on base-station, the 8-bit model (~1.3 GiB
  of VRAM, counted in Ollama's `OLLAMA_GPU_OVERHEAD` so the desktop keeps its
  headroom) in `ghcr.io/ggml-org/whisper.cpp:main-cuda`; on KBU, the Vulkan
  build (`~/.config/containers/systemd/whisper-vk.container`). Both run with
  `--inference-path /v1/audio/transcriptions --convert` and Silero VAD
  (`--vad --vad-model /models/ggml-silero-v6.2.0.bin --vad-threshold 0.35
  --vad-speech-pad-ms 200`), so silence and loud noise come back empty
  instead of as invented subtitle lines such as ご視聴ありがとうございました.
  The CUDA image has kernels up to sm_90; the driver compiles them for the
  5070 Ti's sm_120 on first use (~27 s), cached in
  `~/llm/whisper-cpp/cuda-cache` so a recreated container doesn't pay again. The default 0.5 threshold
  clipped speech in moderate noise. The app also drops those stock phrases and
  prompt echoes, and shows "didn't catch that" without auto-sending.
  Settings → "Mic language" switches Whisper from forced Japanese to
  auto-detect for English or mixed speech.
- Spoken **readings** go to ReazonSpeech k2 v2 first. It's a Japanese-only
  int8 transducer, built from `wkjp/asr/` and run on this VM's CPU behind
  `/asr/transcribe` (raw clip in, `{"text"}` out), at about 0.1 s a word.
  - If ReazonSpeech hears an accepted reading, that's the answer.
    Otherwise Whisper gets its turn as before. When ReazonSpeech has an
    answer, Whisper isn't waited on past 15 s.
  - If Whisper hears nothing or a stock phrase, ReazonSpeech's text is
    judged instead.
  - **Paused Whisper:** if ReazonSpeech has an answer, Whisper gets 6 s,
    with "Checking with Whisper…" shown after 2 s. After that, the
    answer is judged on ReazonSpeech alone, and a miss says so.
  - **Second listens** (dropped r, English slip, own kanji) also give up
    after 6 s instead of retrying.
  - **No silent drops:** while an answer is being checked, the mic button,
    space and Enter say "Still checking your last answer…" instead of
    starting a new listen that would throw it away. On 2026-11-01 KBU's
    guard froze Whisper for 2 minutes mid-session. Readings went to "…" for
    15 s, and a press of space discarded them without a word.
  - Meanings and Talk stay on Whisper; ReazonSpeech is Japanese only.
  - The pronunciation check runs both on every take and on the VOICEVOX
    control, and shows each one's result.
  - **Why:** on 23 real takes from the user (G733 headset, Brave), Whisper
    large-v3-turbo heard 9 as meant, kotoba-whisper v2 11, ReazonSpeech 11,
    and "either Whisper or ReazonSpeech" 15. The same Whisper weights scored
    the same on base-station's CPU as on KBU, so KBU's hardware wasn't the
    limit.
  - **Failure handling:** nginx resolves `asr` per request, so a missing or
    crashing container only turns `/asr/` into a 502, and the app falls
    back to Whisper alone. compose builds the image (`pull_policy: build`);
    the first build downloads the model (~160 MB, pinned revision).
  - **CPU type:** the VM runs with CPU type `host` (since 2026-11-04), so
    ONNX Runtime gets AVX2/FMA; `x86-64-v2-AES` hid them.
- Whisper can still be away: base-station off, or, on the KBU backup,
  `kbu-gpu-guard` freezing `whisper-server` near 100 °C for up to a couple of
  minutes (KBU's RX 6800M runs hot; that's why it's only the backup now).
  Requests hang meanwhile, then nginx answers 504, or 502 as Whisper
  resumes. Reviews, the pronunciation check and Talk hold the clip and send
  it again (`sttPost`): one request at a time, 8 s apart, for up to 3
  minutes, with a "Whisper isn't answering" status. The Reviews "next /
  again" listener doesn't retry.
- The Reviews tab does the WaniKani reviews that are due, WaniKani-style
  (meaning and reading, ~10 items in play, misses come back), answered by
  voice or typing. Meaning answers go to the same Whisper as English,
  reading answers as Japanese with a `ひらがな。` prompt, which gets kana
  instead of kanji for most single words. Checking allows for Whisper's
  habits: vowel length is ignored (がっこう heard as がっこ), digits map to
  readings (さん comes back as `3`), and a word written in kanji is resolved
  through the review's own subjects, the cached vocab, then VOICEVOX's
  `audio_query` reading. When Whisper writes the kanji being asked about,
  the clip is transcribed again with that kanji's readings as the prompt;
  only if it's still the kanji does the app ask "did you say …?". A near
  miss (dakuten, small kana) asks again; a wrong answer only counts after
  "next", so "again" covers a mishearing.
- A spoken reading has to be Japanese, but forced-Japanese Whisper still
  writes English or digits now and then: `10` for てん, because it heard
  "ten". The app judges the sound instead. Romaji becomes kana, and a
  number its English sound (10 → てん), so 天 passes and 変 (へん) doesn't.
  If that misses, the clip is transcribed again with the item's readings as
  the prompt. That pass can only turn a miss into a pass, and only its first
  part counts, because Whisper sometimes copies the prompt's list. If the
  answer still isn't Japanese, the app asks once more before marking it
  wrong. The server ignores `suppress_regex`, so Latin tokens can't be
  banned outright.
- When Whisper can't make out the speech it fills in a stock phrase from
  its subtitle training data, such as お待ちしております for a mumbled ぶんか
  or "Thank you." for a cough. Reviews treat those as "couldn't make that
  out, say it again" rather than as an answer, unless the phrase really is
  the item's answer (`sttStock`, `rvIsAnswer`).
- Meaning and reading questions look different on purpose: meaning is a
  light paper bar and answer box with an `A` badge, reading is dark ink with
  `あ`, following WaniKani's light/dark convention.
- Each tab carries its Japanese word (今日, 練習, 学習, 復習, 話す, 書く, 教科書,
  辞書, 実力, 統計, 設定) above the English, with the reading in the tooltip.
  - **Phones (≤520px):** the top bar gives way to a fixed bottom bar with
    five slots: 今日 Today, 話す Speak, 教科書 Genki (書く Write when there's
    no book data), 統計 Stats and その他 More. More opens a bottom sheet with
    the other tabs, and while one of them is open the More slot shows its
    name. The bar leaves room for the iPhone home indicator
    (`viewport-fit=cover`, `env(safe-area-inset-bottom)`), and Talk's card
    is sized to end above it. Desktop keeps the top bar.
  - **A URL per tab:** `#/today`, `#/practice`, `#/lessons`, `#/reviews`,
    `#/talk`, `#/pron`, `#/write`, `#/genki`, `#/dict`, `#/levels`,
    `#/stats`, `#/settings`, plus `#/log` (Stats with the outside-time form
    focused). A tab click pushes a history entry, so back and forward
    (Android's back button included) move between tabs, and a reload
    reopens the tab. `#/genki` waits for the book data before it opens.
    The service worker is unaffected, because the hash never reaches the
    server.
  - **App shortcuts** (long-press the icon): Today, Speak, GENKI homework
    and Log time (`shortcuts` in the manifest).
  - The active tab has `aria-current="page"` in both bars.
- **今日 Today** is the landing tab:
  - **Waiting:** WaniKani reviews due now (or when the next ones come) and
    new lessons, from `/v2/summary` fetched each time the tab opens; the
    mistake notebook's count; the course unit and its next step; a scene of the day for Talk (the seven scenes
    in turn); Bunpro reviews due (with the sync); and the Anki deck's progress.
  - **Goal:** today's practice minutes (every browser added up) against a
    daily goal (15–90 min, default 30, `S.dailyGoal`), plus the streak.
  - **GENKI first:** with the lesson log loaded, Today leads with two rows.
    - **教科書:** "L6 homework: 5 of 10 done · next: …". Open goes to the next
      open item: its first typed workbook page that isn't done (the answer
      sheet opens), else the lesson card. Items marked `extra` are counted
      apart ("extra: 2 of 9") and come up as next only once the tutor's
      homework is done.
    - **話す Speak L6 (10 min):** today's speaking minutes (Talk, Speak,
      Recall and course time, which includes GENKI drills and role-plays)
      against 10, with three steps for the lesson: **活用 aloud** (the Genki
      tab's conjugation drill with "answer by voice" on), **Drill** (the
      chapter's speaking drill) and **🗣 Role-play** (the chapter's scene in
      Live). A step started from Today is ticked for the day, in this
      browser (`S.tdSpeak`).
    - **Next** then puts open homework first and the speak block second,
      ahead of reviews. The course row moves below the notebook, and the
      course card folds its unit away ("Show course unit ▸", `S.crOpen`).
      The card's 教科書 row stays. Without the lesson log, Today is as before.
  - **Next:** without GENKI, one button for the most useful thing to do: reviews if any
    are due, then the course's next step until it has had 5 minutes today,
    then lessons, the notebook, the course, and last today's scene
    ("Connect WaniKani" without a token). The row buttons go to the same places:
    Reviews and Lessons start once their data is loaded, Drill starts the
    notebook drill, and Play or 🗣 Live opens Talk in today's scene.
- **物語 Stories**, a card at the top of 練習 Practice: short stories to
  read and listen to, written by the Talk model for what the learner knows.
  - **Words:** built from the known words (WaniKani and Anki), with a chosen
    share of new ones (None, 2, 5, 10 or 20%; default 5%, since comfortable
    reading needs about 95-98% known words), taken from upcoming WaniKani
    vocab where they fit.
  - **Grammar:** how many points are started at N5, N4 and N3 comes from the
    Bunpro sync, or is typed in without it, and `site/bunpro.json`
    (Bunpro's grammar library in study order, fetched 2026-11-10: N5 132,
    N4 185, N3 220) turns that into the list of points the story may use.
    Without numbers it falls back to Settings → Grammar focus.
  - **Options:** a topic (or 🎲 / blank for a surprise from travel and daily
    life), length (short, medium, long) and style (polite, plain, or mostly
    casual conversation).
  - **Reading and listening:** hover or tap any word for its reading
    (`glossLater`); after the glosses arrive the card says what share were
    kanji words not yet learned. Listen or Slowly reads it with the chosen
    voice; Hide text blurs it for a listen-first pass; EN per paragraph.
    Then the story's new words and 3 comprehension questions.
  - **Pictures** (🎨, on by default, Claude only): after the story, one
    Claude call per paragraph (three at a time, streamed, the chosen model)
    draws a flat, lightly animated SVG scene (CSS animations inside
    `prefers-reduced-motion: no-preference`), plus 2–4 labels: words from
    the paragraph placed on the things they name, which say the word when
    tapped. The story call adds `cast`, a description of the characters,
    so every scene draws them the same. The SVG is shown through an `<img>`
    data URL, so nothing in it can run or load; `sceneClean` also refuses
    scripts, event attributes, `<image>`/`<foreignObject>`, outside URLs
    and anything over 20 KB. ↻ redraws one scene; a reopened story draws
    what it's missing. Drawings are saved with the 5 newest stories only.
  - **Saved:** the last 20 stories in this browser (`wkl_stories`), reopened
    from "Recent stories". Not synced.
- **教科書 GENKI**, at the bottom of the course card: the textbook the tutor
  teaches. `site/genki.json` keeps only each chapter's grammar points,
  situation and a made-up scene (never the book's text or exercises: the
  repo is public). Pick a chapter; **Drill** writes voice drills on its
  grammar with the words of that chapter the learner has started in the
  Anki GENKI deck (the sync sends each word's `genki::L<n>` tag as `l`),
  and **Role-play** opens its scene in Talk (also under "GENKI" in the
  scene menu), with the chapter's grammar as the focus. Progress is kept
  like a course unit's (ids `g4` to `g7`), outside the course's order.
  Add a chapter to `genki.json` when the tutor gets there.
  - **Which chapter:** the lesson log's current lesson (`GK.cur`, from
    `genki/lessons.json`) when `genki.json` has that chapter, else the
    highest chapter. A chapter picked in the menu wins until the log moves
    to a new lesson; the card says "following your lesson log (L6)" or
    offers to follow it again. Write's GENKI source and Recall's chapter use
    the same choice.
- **教科書 Genki tab**: the textbook lessons from the book data on base-station.
  - **Data:** fetched at runtime from `genki/` (`index.json`, `lessons.json`,
    `vocab/L01.json`…, `pages/tb-NNN.png` and `pages/wb-NNN.png`, printed page
    numbers), a copy of `~/Documents/Nihongo/derived/`. It's derived from the
    books, so it never goes in Git. The tab stays hidden unless
    `genki/index.json` loads, so the site works the same without it.
  - **Current lesson:** the latest `lessons.json` entry, its homework with page
    thumbnails (tap for the full page), and "Mark done". Homework items
    with `"extra": true` are practice the learner added, not the tutor's
    assignment; they list under **Extra practice** below the homework.
    Items keep their place in the array either way, since ticks are keyed
    by index and text. An extra item may carry `"predict": "likely"` or
    `"maybe"`, a guess at the tutor's next assignment (the entry's
    `predict_note` says how it was made): those list first in Extra
    practice with a "likely next" / "maybe next" tag, and Today suggests
    them first once the assigned homework is done.
  - **Done, on every device:** an item is done when it's ticked on the card
    or when every typed workbook page of it is done; whichever changed last
    wins, so unticking after the pages were done holds until a page changes
    again. Ticks go to `genki/hw/<entry date>-wb-000.json` (`{v, kind:
    "done", date, items: {"date|n|text": {done, at}}}`; page 000 is never
    homework, so nginx's existing `hw/` pattern takes it), read, merged per
    item by time and written back. A page is done by its graded sheet's
    `done_at`: set by **Mark page done** in the sheet, or by a grade with
    every item answered and ✅ (`done_by: "auto"`, cleared again by a
    re-grade with a ✏️). Sheets saved before `done_at` existed count as done
    if they were graded all ✅. Ticks made in a browser before this
    (`wkl_genki_done`) are sent up once.
  - **Workbook answers:** each workbook page of the homework gets **Answer**
    when `genki/wb/NNN.json` (the page's exercises as text) loads with
    `gradable: true`; otherwise the card says why (e.g. listening: answer on
    paper). The sheet shows the page (tap to enlarge) beside its exercises,
    or above them on a phone, with one box per item (buttons for choices).
    Kana, romaji (turned into hiragana when you leave the box) or IME.
    Drafts are kept in this browser as you type (`wkl_genki_hw`).
    - **Grade** sends the answered items, with the instructions, context,
      example, picture notes and the worksheet's model answer as a
      reference only, to Claude Sonnet (`claude-sonnet-5-5`, through
      `/claude/`). The rules: ✅ or ✏️ per item, any correct variant counts,
      no rewriting a correct answer, personal items judged on grammar and
      fit only, grammar up to the page's lesson, kana for kanji is fine,
      blanks are skipped. Each item shows its mark, the fix and one line on
      why, plus a score; **Re-grade** after edits.
    - **💬 Ask** on a graded item opens a chat with Claude as a tutor
      (`askSystem`), which knows the question, the answer and its grading.
      If Claude agrees a ✏️ was a mistake, a button marks it ✅ and saves
      the sheet. The 💬 Ask button in the header is the same chat for any
      question. It uses Talk's model, and chats stay in this browser
      (`wkl_ask`, the newest 60).
    - **Saved** to `genki/hw/<lesson date>-wb-NNN.json` (`{v, date, page,
      lesson, worksheet, answers, grading, graded_at, model, done_at,
      done_by, revs}`), so opening
      the sheet on another device brings back the answers and marks. Local
      edits newer than the saved sheet win until the next grade.
    - **Start over** empties the page to answer it again; the answers and
      marks so far go under **Earlier attempts**, each with its date and
      score. Re-grading changed answers keeps the ones graded before too.
      **Bring back these answers** swaps an attempt with what's on the sheet.
      Attempts are the sheet's `revs` (newest first, `{at, answers, grading,
      graded_at, model, redo}`), so they're on every device and in the
      backup. A new attempt reaches the server when it's graded; until then
      the saved sheet is the last graded one. A save reads the server's copy
      first and keeps any attempt it has that this browser doesn't. A done
      page stays done when it's started over.
    - After grading, the sheet offers **Mark page done** (or undo) and **Add ✏️ to
      notebook**: each fix goes into the mistake notebook as a correction
      tagged Workbook (drilled like Talk's; the notebook's Talk filter is
      now "Fixes").
    - Tests: `node wkjp/tools/hw-grade-test.mjs` (the prompt, reading the
      reply, the score, romaji).
  - **Tutor lessons (授業):** a card under the lesson card.
    - **Log a lesson:** paste Kenya's "What we did today / Homework"
      notes. They're read the way base-station's `genki.py lesson add`
      reads them (`gkParseNotes`): headings, bullets, lessons named as Ch.6,
      L6, Lesson 6 or 第6課, and page homework (`p.70-71`, `pp. 180 & 182`,
      `p.50-3`) on the workbook unless the textbook is named. "Study Ch.7
      vocab" becomes that lesson's vocabulary pages from `index.json`. A
      preview shows what was read, and Lessons can be typed over.
    - **Saving** PUTs `genki/log/<date>.json` (`{v, date, lessons, covered,
      homework, notes, raw, minutes, at, by}`). The app reads every file in
      `GET /genki/log/` and puts them over `lessons.json`'s entries; for
      the same date the app's entry wins (`gkMergeLog`), and the lesson card
      says "logged in the app". Picking a date already logged in the app
      loads its notes again to fix them. Minutes, if given, go into Stats as
      tutor time for that day (the shared outside-time file, one entry per
      lesson date, id `gk<yyyymmdd>`, so saving again updates it).
    - **Prep for next lesson:** Claude Sonnet (`claude-sonnet-5-5`, streamed,
      closed schema `GK_PREP_SCHEMA`) writes a 5-line grammar recap of the
      current lesson, 5 sentences about his week with that grammar (male
      register, 私/僕, from About me) and 3 questions Kenya is likely to ask
      with model answers. Under them go the recent ✏️ from the last three
      lessons' graded workbook sheets (`gkRecentFixes`, straight from the
      sheets). 🔊 reads each line; **Copy as text** is for pasting into
      iTalki's chat. The last sheet is kept in this browser
      (`wkl_genki_prep`) and shows again for the same lesson.
    - Tests: `node wkjp/tools/genki-log-test.mjs` (invented notes and
      sheets).
  - **Ichidan & godan (動詞):** multiple choice for telling the verb groups
    apart and picking the て-form (きて / きって / きいて). Three question
    types, mixed or one at a time: ichidan or godan (only verbs in る, the
    rest are always godan), pick the て-form (wrong choices are look-alikes'
    real forms, then the other rules put on the same verb), and which verb a
    て-form comes from. Every answer shows the rule and how to check it with
    ます (`verbWhy`). Results are kept per rule, not per word (`tePattern`,
    `wkl_verb`), and weak rules come up more; a miss comes back three
    questions later. Verbs are a built-in list plus the lessons' own. Keys
    1–4, Enter and space work after a click in the card.
  - **Conjugation:** the dictionary form of a verb or adjective from the
    lessons up to the one picked (plus 走る 知る 切る 要る, る-verbs that are
    u-verbs); type the ます, て, た or ない form, or an adjective's polite
    present or past, affirmative or negative (kana, romaji or IME). The rule
    engine is `conjugate` in the page's pure functions, using the vocab's
    `verb_group`; the right form is then read aloud. Look-alike u-verbs, the
    exceptions (行く, ある, する, 来る) and いい / きれい / きらい come up more,
    and so do missed ones (`wkl_genki_conj`). Tests:
    `node wkjp/tools/conjugation-test.mjs`.
    - **By voice:** 🎤 Say it (or space outside the box) records one answer
      the way Recall does: the mic detector with a short 0.9 s end, then
      Whisper and ReazonSpeech side by side (`sayOnce`). The closer hearing
      is judged against the form's kana and text (`sayBest`, `crMatch`), and
      ≥ 0.8 is right. A miss says what was heard and can be said again. Show
      gives up, and only a first-try answer counts as right in the stats.
      "Answer by voice" (`S.gkCjVoice`) opens the mic for every new word,
      and leaving the tab closes it. Each spoken answer adds to the day's
      sentences said and to the mic's voice seconds; the minutes count as
      Genki tab time.
  - **Lesson vocab:** "Genki L1"… as a pool in Practice's quiz (on the tab, or
    "Words from" on Practice's session card), with all three question styles;
    dictation checks the kana.
  - **Sentences:** `genki.json` `sentences` has about 20 original sentences
    per lesson (L1-L6), written for wkjp with only that lesson's grammar and
    vocab up to it. A lesson's join Practice's sentence pool once the lesson
    log (or, without it, `genki.json`'s chapters) reaches it.
- **講座 Course**, a card on Today under the summary: a 31-unit course by
  trip situation for a learner who is just starting to speak (はじめまして,
  ordering, finding places, restaurants, trains, ryokan, shopping, small talk
  about work, home and hobbies, reasons, plans, reservations, casual speech,
  then dress rehearsals). Units are in `site/course.json`: what you'll
  be able to do, the grammar (N5 first, then N4, in step with
  Bunpro), 10 phrases, drill notes for the model and a role-play scene.
  - **Steps:** each unit has three, 5-10 minutes each.
    - **Phrases:** hear and repeat each phrase (🎤 checks it: Whisper's
      text against the phrase's kana, through VOICEVOX's reading when
      Whisper writes kanji), then a recall round from the English ("hear"
      phrases: from the audio). "Again" brings one back at the end;
      finishing the round is the step.
    - **Drill:** the Talk model writes 8 exchanges for the unit (the last 2
      reuse earlier units' phrases): a line someone says, in Japanese and
      read aloud, and an English cue for what to answer. The learner
      answers by voice or typing; the model judges it good, close or
      wrong, gives one fix and note, and misses go into the mistake
      notebook. 💡 steps from the pattern to the first words to the whole
      answer. Scored on the first try (good without hints 1, good with
      hints or close ½), 75% passes.
    - **Role-play test:** the unit's scene in Talk (also in Talk's scene
      menu under "Course units"). While a unit scene is on, its JLPT level
      and grammar points stand in for Settings' grammar focus, and the
      model gets the unit's notes and phrases. Reaching every goal with 2
      hints or fewer passes.
  - **Hints in Talk:** 💡 by the input, in any conversation: what the other
    person said, then what to say and how to start, then a whole reply to
    hear and "use". In a unit scene each step counts toward the limit.
  - **Which unit:** the one picked in the menu, until it's finished after
    being picked; then the first unfinished one. Nothing is locked. The
    pace is about a unit a week, only as a guide; finishing sooner is fine.
  - **Small-talk track:** seven units mixed in among the others, for
    casual conversation with people anywhere: the questions everyone asks,
    casual speech, reactions and asking back, drinking, talking to the chef
    at a counter (`ck1`), local talk, and a last dress rehearsal (`iz1`-`iz6`).
    In scenes marked `casual: true` (the `iz` ones and `u22`) the partner
    speaks casually and the learner stays polite; the chef stays warm and
    polite. Progress is saved by unit id, so adding units doesn't disturb it.
  - **About me:** name (katakana), where you're from (Japanese) and a few
    English lines. They fill the {name} and {from} phrases (left out until
    set) and go to the drills, Talk and its hints.
  - **Storage:** one file per browser, `/opt/wkjp/course/cp-<id>.json`
    (nginx `/course/`, like the notebook), saved 2 s after a change and
    when the page hides. Merged: each step's latest time and the best drill
    score from any browser; About me and the chosen unit from whichever
    changed last.
  - Time in a course step counts as **Course** in the practice-time log.
- **話す Speak** holds three modes, picked at the top: **会話 Conversation**
  (Talk), **発音 Pronunciation** (the pronunciation check and the
  type-and-listen box, which used to be their own tab) and **単語 Recall**.
  The tab stays lit in all three; Pronunciation and Recall share the
  `tabSpeak` view, without a button (`S.spMode`).
- **単語 Word recall** is the other direction from Reviews: the English for
  a word started in Anki (GENKI, Post-1.5k: `study.working`, started and not
  mature), and the learner says the Japanese (space, or 🎤) or types it.
  - **Checking:** on the kana, against the reading and the word, so the
    kanji Whisper picks doesn't matter; Whisper and ReazonSpeech both
    listen and the closer hearing counts (≥ 0.8 is right). A wrong answer
    shows what was heard, not the word; 💡 reveals the reading a kana at a
    time; **✓ That counts** accepts another right word; **Show** gives up.
  - **Order:** words missed last time first, then new ones, then the least
    sure (per-word results in this browser, `wkl_recall`). A word not
    right first time comes back once at the end of the set; the summary
    lists the misses with **Practise the missed ones**.
  - **Options:** all started words or the current GENKI chapter's; 10, 20
    or all. The mic stays open for a set and closes at the end.
  - Recall time counts as output (`recall`), and the mic's voice seconds
    count too.
- **書く Writing:** workbook-style practice, all generated (never text from
  a textbook: the repo is public). Sources: the current **GENKI chapter**
  (its grammar and the chapter words started in Anki), the current **course
  unit**, **Translate** (English sentences to write in Japanese), and a
  **Diary** prompt (3-5 sentences about your day, using About me). Type an
  answer, or **🎤 Say it**: Whisper writes what was said into the box (after
  anything already there, up to a minute a take), the learner fixes any
  mishearing and checks; the checker is told the answer was spoken, so
  punctuation and kanji choices don't count against it. The mic closes after
  each take. 🔊 / 🐢 read a Japanese question aloud (normally or slowly),
  and the corrected, natural and model answers each have a 🔊. Check
  (Ctrl+Enter) returns a verdict, the corrected answer, up to
  3 fixes (into the mistake notebook), what went well, a more natural
  version and a model answer. 💡 shows the grammar to use, then how a model
  answer starts. Diary entries are kept in this browser (`wkl_diary`).
  Writing time counts as output, and each Japanese sentence checked counts.
- The 辞書 Dictionary tab is a Japanese-Japanese dictionary written, as far
  as it can be, in words the learner already knows:
  - **Writing:** the Talk model (Settings → Conversation partner; Claude,
    or Ollama) writes a 国語辞典-style entry: up to 3 senses, short
    plain-form definitions, an example each, an English gloss behind a
    toggle. The system prompt lists up to 3,000 learned words, newest first,
    and is a cache point of its own, so each lookup reads it from cache.
  - **Checking:** definitions come back as token lists (surface, reading,
    dictionary form), so the app checks each kanji word against the learned
    set itself. Kana-only words count as grammar. If under 90% of the
    definitions' kanji words are known, the model gets one rewrite request
    naming the unknown ones; the draft shows meanwhile, and the rewrite is
    used only if it's better.
  - **Reading:** unknown words get a dotted underline and their reading
    above; known ones go without ("All readings" shows them). Any kanji word
    can be tapped, or focused and Enter, to look it up, with ◂ back to the
    previous entry. Lesson Meaning pages and review answers link to it.
  - **Cost and cache:** entries are kept in this browser (`wkl_dict`, the
    newest 400; `wkl_dict_recent` for the chips), so a second look-up is
    free. Live, a new word took 4–9 s and about one US cent on Sonnet 5.5.
    Input can be kanji, kana, romaji or English; the model picks the word
    meant.
- After a wrong answer the item's reading is spoken (setting, plus 🔊 / `p`).
  The mic stays off while it plays, so it doesn't hear itself.
- "Let me check the results before they're sent" (on by default) holds
  finished items in localStorage (`wkl_rv_hold`) instead of sending them.
  The done card lists them: mark a miss correct if Whisper misheard, untick
  one to leave it due, then send. Held items are left out of new sessions.
- Finished items are POSTed to `/v2/reviews`. That needs a token with
  `reviews:create`; the default read-only one gets a 403, and the results
  wait in localStorage (`wkl_rv_outbox`) until a token that can write is
  pasted on the Reviews tab. "Send results to WaniKani" off makes it
  practice only.
- The Lessons tab teaches the items WaniKani has unlocked
  (`immediately_available_for_lessons`, up to the subscription's level):
  - **Order and size:** WaniKani's, by level, then radicals, kanji and
    vocabulary, then `lesson_position`. The batch is the account's
    `lessons_batch_size` unless "Items per lesson" overrides it.
  - **Pages:** parts (radicals of a kanji, kanji of a word), meaning, reading
    and context, with WaniKani's mnemonics and hints (its `<kanji>`-style
    markup turned into the item colours, everything else escaped), the
    learner's own notes and synonyms, and the example sentences.
  - **Audio:** vocabulary plays WaniKani's own recordings, one voice actor
    throughout; kanji readings, sentences and any failed recording use the
    app's voice. `lessons_autoplay_audio` plays it on arrival.
  - **Quiz:** the Reviews card and engine, moved onto the Lessons tab, with
    voice or typing and misses coming back. It won't start while a review
    session is open, and Reviews won't start during it.
  - **Starting:** each item passed is `PUT /v2/assignments/<id>/start`, as
    WaniKani asks for lesson quizzes instead of reviews. That needs
    `assignments:start` on the token; until then the items wait in
    localStorage (`wkl_ls_outbox`) with a box to paste a token that can.
    A 409/422 (already started elsewhere) is dropped with a note.
- Kanji and vocabulary get a picture, on the lesson's Meaning page and with
  the answer after a miss in Reviews. Radicals don't: their meanings are
  WaniKani's own names. The first of these wins:
  - **The learner's choice**, from "Change" on the picture: a photo, an
    emoji, "No picture", or "Automatic" to go back. Choices live in
    `/opt/wkjp/pics/picks.json` on the VM (nginx `/pics/picks.json`, GET and
    PUT only, 1 MB cap), keyed by subject id, so they follow the learner
    between devices. A save reads the file, changes one entry and writes it
    back, and writes nothing if it can't read it first. Not pruned; not
    backed up beyond the VM.
  - **Japanese Wikipedia:** the lead image of the article titled with the
    word (redirects followed, disambiguation pages skipped), 50 words per
    request, cached per browser in `wkl_pic_auto`. Kana-only words are left
    out because they too often land on a song or a film.
  - **An emoji** whose CLDR name or keyword is the word or its meaning
    (`site/emoji.json`, built by `tools/build-emoji.py` from a pinned CLDR
    release). English matches must start or end the emoji's name, so "big"
    doesn't find 😃 "grinning face with big eyes".
  - The chooser searches Japanese Wikipedia for the word and Wikimedia
    Commons for the meaning, or for whatever is typed. Each photo links to
    its file page for the author and licence.
- The **mistake notebook** (a card on the Reviews tab, hidden during a
  session) collects what to go over again:
  - **Review and lesson misses:** recorded when a miss is confirmed (Next,
    not "Misheard, again"), with the question, the right answer and what
    was typed or heard. Missing the same item again bumps its count.
  - **Talk corrections:** when the sentence check corrects Japanese the
    learner wrote, the sentence, the correction and the note.
  - **Drill:** flashcards, up to 20, most-missed first. Space shows the
    answer (and plays it); 1 is "again", which brings it back at the end,
    and 2 is "got it". × removes one from the list.
    - **Fixes said aloud:** a correction (Talk, course or workbook ✏️) asks
      for the corrected sentence spoken: 🎤 or space listens, and the
      hearing is checked against the fix and its VOICEVOX reading, Recall's
      way (≥ 0.8). A match shows the answer with "✓ That's it"; a miss says
      what was heard. S (or Show) still shows it. Each try adds to the
      sentences said.
  - **Storage:** like the practice-time log, one file per browser,
    `/opt/wkjp/notebook/nb-<id>.json` (nginx `/notebook/`, GET and PUT for
    that name pattern, plus a listing), saved 3 s after a change and when
    the page hides. The app merges every browser's file. An entry shows
    while its latest miss is newer than the latest "got it" for it from any
    browser, so clearing it on the phone clears it on the desktop too.
    Each browser keeps up to 500 entries.
- The Stats tab's **Practice time** card leads with **output**, since
  speaking is the learner's main gap:
  - **Types:** every kind of time is output (Talk, Speak, word recall,
    Writing, the Genki tab, course steps, tutor and conversation, writing
    outside), input (Practice and stories, outside input) or study (reviews,
    lessons, dictionary, Anki and Bunpro) (`TIME_GROUP`), each with its own
    colour: output blue `#3987e5`, input amber `#c98500`, study magenta
    `#d55181` (`--c-out`, `--c-in`, `--c-study`). The three were checked
    with a colour-blindness validator on the card surface (all pairs: worst
    CVD ΔE 13.2, normal 19.3, each at least 3:1); green stays the "target
    met" colour. The 14-day chart stacks output at the base of each bar,
    then input, then study; the week shows a split bar with each type's
    time and share, then the activities under each type.
  - **Target:** output today against a daily target (`S.outputGoal`,
    default 45 min), with the 7-day average and days at target. Today shows
    the same bar under the daily goal.
  - **Voice and sentences:** per day, the seconds the mic heard the
    learner's voice (the speech detector's count wherever `micUtterance`
    listens; the take's length for Talk's press-to-talk mic) and the
    Japanese sentences they produced (Talk lines, drill answers, phrases
    said in the course). Kept as `counts` next to `days` in the same
    per-browser file and added up across browsers.
  - **Time outside wkjp:** a form adds time for any past day: a kind (a
    tutor or conversation, `tutor`, speaking; writing such as homework or a
    diary, `writeout`; both output), videos, podcasts and reading (input),
    Anki or Bunpro (study)), how long (`45`, `1h30`, `1:30` or `1.5h`,
    `parseDur`), the day (a date picker with Today and Yesterday chips) and
    an optional note. A line confirms it ("Added 1 h writing outside … to
    Mon, Dec 14"). They count toward the daily total and streak.
    - **Storage:** one shared file, `/stats/time-590fec60277d35d4.json`
      (the id is `sha256("wkjp:manual")[:16]`, so nginx's existing `stats/`
      pattern takes it). Each entry is kept separately in `entries`
      (`{id, day, kind, sec, note, at, by}`). Every device reads the file,
      changes one entry (add, edit, delete) and writes it back, and nothing is
      written if the read fails (`timeManualApply`). The file also carries
      the `days` its entries add up to, and its `ua` starts with `manual:`.
      So `timeMergeDays` and older copies of the app count it like any
      device: synced Anki and input time still counts as the larger of the
      two, never both.
    - **Older entries:** minutes typed before this went into each browser's
      own file. They still count. The day view lists them, and the browser
      that added them can remove them.
  - **Calendar:** a month grid above the 14-day chart. Each day is shaded by
    its total (1, 15, 30, 60 and 120+ minutes), with a dot for output. ◂ ▸
    move between months, and the grid is a `role="grid"` that arrow keys move
    through. Picking a day (or a bar in the 14-day chart) shows its time by
    kind, then where it came from (`timeDaySources`): tracked in wkjp,
    synced (Anki or nijapanese) and logged by hand, with each entry's note,
    **Edit** and ×. **+ Add time to this day** fills that day into the form.
  - **Synced from base-station:** `wkjp/tools/time-sync.py` (user timer
    `wkjp-time-sync`, every 15 minutes) writes two more per-device files:
    Anki review time as Anki & Bunpro (session time from the review log:
    gaps under 2 minutes between answers, else the card's own time; days
    start at 4am) and nijapanese watching time as Input (outside), from the
    `Export (*).json` activity exports dropped in `~/Downloads` (sessions
    remembered by id, so exports may overlap). Only days from 2026-12-17 on;
    earlier ones were added by hand. Files whose `ua` starts with `auto:`
    don't add to time typed into the form for the same kinds: each day
    counts the larger of the synced Anki & Bunpro / Input (outside) time
    and everything else (`timeMergeDays`, tested by
    `wkjp/tools/time-merge-test.mjs`), so entering it by hand too never
    counts twice. Install like the other tools:
    `install -Dm755 wkjp/tools/time-sync.py ~/.local/bin/wkjp-time-sync`,
    the two `wkjp-time-sync.*` units, then `systemctl --user enable --now
    wkjp-time-sync.timer`. `wkjp-time-sync --dry-run` shows what it found.
- The same card is a rough log of active time:
  - **Counting:** a 15 s tick adds to today's total for the open tab's
    activity (Lessons, Reviews, a course step on Today, Talk, Speak, Write,
    the Genki tab as "GENKI homework & conjugation", Dictionary, Practice;
    not Stats, Settings, Levels or the rest of Today). It counts only while the page is visible, and only if the
    learner has pressed, clicked, scrolled or touched in the last 2 minutes,
    or the mic is open or audio is playing (hands-free Reviews, Live mode).
  - **Storage:** each browser has a random id (`wkl_device`) and its own
    file on the VM, `/opt/wkjp/stats/time-<id>.json` (nginx `/stats/`, GET
    and PUT only for that name pattern, 256 KB cap), saved at most once a
    minute and when the page hides. No browser writes another's file, so
    there's nothing to merge or lose. The Stats tab reads the listing
    (`/stats/`, autoindex JSON) and adds every browser up. Not pruned; a
    browser keeps two years.
  - **Shown:** today, the last 7 days, all time, a streak of days with 5+
    minutes, minutes a day for 14 days (hover or focus a bar for the day by
    activity), and the last 7 days by activity.
- The **Levels** tab (実力) estimates a JLPT-style band (入門, then N5 to N1)
  and a Lv number (the band in tenths, 1 to 60) for seven skills, with an
  overall average, a radar, a card per skill and a chart over time:
  - **Knowledge:** Vocabulary is WaniKani vocabulary plus Anki words, each
    word once, 1 for Guru+ or mature and ½ while learning; Kanji is WaniKani
    kanji the same way (assignments with their dates, fetched by the tab and
    cached 6 hours as `wkl_lv_wk`); Grammar is the Bunpro points started
    (Practice → Stories → Grammar from Bunpro, also editable on the Grammar
    card) or the grammar in drilled course units and GENKI chapters,
    whichever is more.
  - **Words from input:** "🧪 Check words from input" on the Vocabulary
    card runs a yes/no check: 40 main-deck (Kaishi) words not started in
    Anki and not counted from WaniKani, shown in kana and spoken, plus 8
    made-up words (a real reading with morae swapped, 3+ morae, kept only
    if no word list has it). "I know it" is confirmed by picking the
    meaning from four. Known share = (hits − false alarms) / (1 − false
    alarms), times the pool, is added to Vocabulary from that day as known
    from input (`vc[day]` in the time file, merged by the highest). Rerun
    it now and then; the chart steps up at each check.
  - **Use:** Listening, Speaking and Writing are all-time hours from the
    practice-time log (`LV_ACTS`: Speaking is Talk, Speak, word recall,
    course steps and `tutor`; Writing is Write, the Genki tab and
    `writeout`; time logged as `tutor` before the split stays speaking), and Reading is the average of the three
    knowledge skills. Each is capped ¾ of a band above the weakest knowledge
    under it, and the card says what's holding it back; the top note names
    the skill to work on.
  - **WaniKani card:** the time put into WaniKani since the start, and the
    study time left to the next level; both also on Today's 昇級 row.
    WaniKani records no times, so time so far (`wkSpent`) is its lifetime
    count of reviews (right meaning answers in `/review_statistics`, one per
    finished review) and started lessons, times the seconds below. `wkLevelPlan` (pure, tested by
    `wkjp/tools/wk-level-test.mjs`) takes the level's items and counts the
    lessons and expected reviews until 90% of its kanji pass, with the
    radicals they wait for, times seconds per review and per lesson. Those
    come from the time log once 50 reviews or 20 lessons were done here
    (`counts` `rv`/`ls`), else 12 s and 60 s, or what's typed on the card
    (`S.wkSecR`, `S.wkSecL`). Accuracy is WaniKani's review statistics for
    items reviewed in the last 120 days. The "usual pace" date assumes
    reviews wait as long as makes a whole level take the median of the last
    five; the soonest date assumes none wait or miss. Also shown: the daily
    load of every review due until then, and the whole level with its
    vocabulary. Fetched hourly (`wkl_wk_level`), and again after reviews or
    lessons are sent.
  - **Thresholds** (`LV_SKILLS`) are learner-community figures, since JLPT
    publishes none: words 800/1,500/3,750/6,000/10,000, kanji
    100/300/650/1,000/2,000, input hours 25/120/350/800/1,500, speaking
    hours 5/25/80/200/450, writing hours 2/10/40/100/250 for N5 to N1;
    grammar is 80% of each level's Bunpro list (N2 and N1 assumed 200 and
    250 points).
  - **History:** vocabulary and kanji from WaniKani's started and passed
    dates and Anki's `d`/`md`; hours from the time log. Bunpro's
    sync gives today's counts, not past ones, so
    each browser notes its grammar figure in its time file (`lv`, merged by
    the highest) on each day the tab is opened, and the Grammar card's "Add
    past progress" adds dated points by hand (`lv[day]` with `m: 1` and the
    N5/N4/N3 counts as `n`; × removes them). The chart joins the points with
    straight lines, never going down, and holds the first figure before it.
    The tab shows the highest any browser has noted, as Bunpro counts are
    kept per browser.
- nginx gzips JSON, CSS, JS and SVG (and HTML, always): `index.html` and
  `emoji.json` are a few hundred KB each.
- The Speak tab's pronunciation check plays words one at a time:
  - **Word order:** words you type first, then readings your reviews
    misheard (`wkl_voice_misses`, the last 30), then random learned
    vocabulary. With nothing loaded, it uses one-sound pairs
    (病院/美容院, 切手/来て).
  - **Each take:** goes through the Reviews reading call with
    `response_format=verbose_json`. That gives whisper.cpp's language
    probabilities even when forced to Japanese, shown as "% Japanese".
  - **The control:** VOICEVOX says the word, with half a second of silence
    each side because Whisper clips a bare word, and goes through the same
    call. When Whisper misses VOICEVOX too, the page says the word is hard
    for Whisper.
  - **Vowel length:** Reviews ignore it, but here a real difference shows
    as ≈ (cut short, added, or in the wrong place: りょこう heard as
    りょうこう or りょうこ). The beats are compared with long vowels spelled
    one way, so がっこお and ギョー aren't mistakes.
  - **Mic:** each take shows how far the voice stands above the
    background, measured from the clip. It also flags 0.3 s or more of
    exact digital silence, which means a gate in the browser or headset
    holds the mic shut until you speak and can clip the first consonant.
    A G733 headset through Brave measured 21–34 dB with the gate on every
    take. VOICEVOX measures about 66 dB.
  - **Stock phrases** are labelled as such, not as what you said.
  - **"Automatic gain"** is its own switch, on by default, apart from noise
    suppression. With both off, a G733 voice came in about 10 dB quieter
    (-25 to -38 dBFS peaks), and the quiet takes were the misheard ones.
    Saved sessions record `micAGC`.
  - **"Browser noise suppression":** switches the browser's
    noise/echo/gain processing for the check and Reviews alike.
- Check takes are PUT to `/rec/<session>/NN-T.webm`, with a `session.json`
  holding what was heard. nginx stores them in `/opt/wkjp/rec` with WebDAV
  PUT:
  - It takes nothing else: a name pattern, 2 MB at most, no DELETE.
  - `GET /rec/` lists sessions as JSON.
  - wkjp-sync creates the directory for nginx's uid 101 and deletes
    sessions older than 90 days.
  - The directory sits outside the synced tree, so the VM is still
    disposable: losing it only loses recordings.
- The app's mic detector (`micUtterance`) decides when an answer starts and
  ends, before anything is sent:
  - **Start:** speech must stand about 15 dB over the room and never under
    -48 dBFS (`MIC_MIN`, `MIC_OVER`), for 150 ms.
  - **Room level:** the quietest level of the last 3 s, so it doesn't creep
    up while someone talks.
  - **End:** 0.8 s at 15 dB under the answer's loudest point (`MIC_TAIL`),
    so hiss a headset lets through after its gate opens can't hold the mic
    open.
  - **Why:** the old fixed -36.5 dB threshold missed a G733 headset with
    browser processing off. Voices peaked at -34 to -18 dB, but some only
    stayed over the line for 50–100 ms. The G733 gates its mic itself:
    digital silence until speech, with or without browser processing.
- Reviews records what the app's own mic detector saw every time it
  listened: peak level against the threshold, speech time and background
  floor, as `sent`, `silent` or `cancelled`.
  - With "save my spoken answers" on (the default), each answer clip goes to
    `/rec/<session>/NNNN-1.webm`. A `session.json` with `kind: "reviews"`
    holds what Whisper and ReazonSpeech heard and the verdict.
  - A listen where the voice got within half of the threshold, but never
    crossed it, says so instead of quietly starting over.
  - The level meters mark the threshold at 40% and turn green above it.
- `wkjp/tools/rec-report.py [session]` (newest by default) runs a session's
  takes through five Whisper settings: the app's, no prompt, the answer as
  the prompt, auto language, and beam search. It also runs three VOICEVOX
  voices, then sorts each word into fine, whisper, settings, close or you
  (see the script header). Run it from the LAN.
- Changes to anything here go live within ~5 minutes of merging, via
  `wkjp-sync`. nginx config changes trigger a reload.
- Stateless, so the VM can be replaced freely.

## Immersion check (Practice tab)

Ranks videos and episodes by how much of them the learner's own words cover.

- **Adding:** a pasted transcript or Japanese subtitle files (.srt, .ass,
  .vtt, .txt; many at once), as one of two kinds. **A video** (nijapanese,
  YouTube) has a title, and optionally where it's from and a link. **A
  show's episodes** have a show and episode number, read from the file name
  if there is one. **Edit** renames an entry or changes its kind. Songs,
  signs, sound effects, speaker names and a second language are dropped.
  Adding the same title, or show and episode, again replaces it.
- **Splitting into words:** kuromoji in the browser (`site/vendor/kuromoji.js`,
  Apache 2.0). Its dictionary, about 18 MB, comes from jsDelivr at a pinned
  version and only when a transcript is added. No Claude calls.
- **Saved:** `immersion/im-<id>.json` per entry (`/opt/wkjp/immersion`), with
  `kind: "video"` and its source in `show` for a video, and no `kind` for an
  episode. It holds the words, which of them each line has (sorted, so not the text), grammar
  patterns per line, and speech time. Removing one leaves `{del: true}`.
  `immersion/known.json` holds the words ticked **I know it**.
- **Score:** worked out on every visit, so it rises with study. Known words
  are WaniKani's learned ones, Anki's started ones, GENKI vocabulary up to
  the current lesson and ticked ones. The percentage is the share of all
  words said, counting particles and endings as known and leaving names out;
  it sets the rank. Katakana words count as known unless that's switched off.
  95% "Comfortable", 90% "Good immersion", 80% "A stretch": rules of thumb
  from reading research, eased for video.
- **Grammar:** `IM_GR` finds 37 patterns, each studied when its GENKI lesson
  is reached or its point is started on Bunpro. Shown, not ranked on.
- **Learn these first:** the unknown words said most in the listed episodes,
  and what learning them would do to the average.
- Tests: `node wkjp/tools/immersion-test.mjs`.

## GENKI lesson data

The Genki tab reads `/genki/`: the page index, the lesson log, per-lesson
vocab and homework page images. They are derived from the learner's own
copies of the books, so they live only in `~/Documents/Nihongo/derived` on
base-station and in `/opt/wkjp/genki` on the VM, never in git.

- **Job:** `wkjp-genki-sync`, a user timer on base-station every 15 minutes.
  It PUTs `index.json`, `lessons.json`, `vocab/LNN.json`, `wb/NNN.json`
  (each workbook page's exercises as text, for typed answers; format in
  `derived/wb/SCHEMA.md`) and `pages/{tb,wb}-NNN.png` when their SHA-256 changed (state in
  `~/.cache/wkjp-genki-sync/sent.json`). If the VM has no `index.json`,
  e.g. after a rebuild, it sends everything again. `index.json` goes last,
  so the tab only appears once the rest has arrived.
- **Install:** `install -Dm755 wkjp/tools/genki-sync.py
  ~/.local/bin/wkjp-genki-sync`, `install -Dm644 -t ~/.config/systemd/user
  wkjp/tools/systemd/wkjp-genki-sync.*`, then `systemctl --user
  daemon-reload && systemctl --user enable --now wkjp-genki-sync.timer`.
  `wkjp-genki-sync --dry-run` lists what it would send.
- **Pages:** every workbook 会話・文法編 page (printed 16–118) and every
  textbook vocabulary page is rendered into `derived/pages/` (`genki.py
  page wb|tb N`, 150 dpi, about 0.3 MB each), so any homework the tutor sets
  has its image on the VM; `derived/wb/NNN.json` holds the worksheets' text.
- **Lessons logged in the app:** `genki/log/<date>.json`, written by the
  app and listed by `GET /genki/log/`. nginx makes `log/` inside
  `/opt/wkjp/genki` on the first PUT, so wkjp-sync needs no new directory,
  and `wkjp-backup` copies them. `lessons.json` stays base-station's (the
  sync overwrites it). `genki.py homework` reads the app's lessons and its
  done state too (ticks and typed pages, the app's rule), unless
  `--offline`.
- **Typed answers:** the app PUTs each graded worksheet to
  `genki/hw/<homework date>-wb-NNN.json`, and the homework ticks to
  `genki/hw/<homework date>-wb-000.json`; `GET /genki/hw/` lists them. They
  and the lesson log are the only `/genki/` data made on the VM, so
  `wkjp-backup` copies them.
