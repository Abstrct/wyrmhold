# Wyrmhodl

*When the sky broke, alpha fell like rain.*

Wyrmhodl is a sky-realm of floating isles above a sea of cloud. Bind a soulstone, swear to a coven, seek your isle and hatch your Elder Wyrm. Delve wildroot from your isle's marrow and brew it into **alpha**, the first light: it wakes your springs, calls beasts out of the circle, and once brewed can never be stolen. Then read the sky, ride out, and take what other wardens leave unbrewed.

Wardens in the Sky Atlas are real players. You can learn to fight before taking the oath. Practice battles and stars stay on your device.

## Play

```bash
pnpm install
pnpm dev        # http://localhost:5191
```

Or in a container, which serves the built game on one port:

```bash
docker build -t wyrmhold .
docker run --rm -p 8080:8080 wyrmhold     # http://localhost:8080
```

Choose **Play a battle** at the Gate to borrow Ysolde’s beasts in **The Borrowed Brood**. Pick a pair of beasts, check who takes the hit, then **Unleash**. Fell the opposing Wyrm in three blows. Keep every beast standing for a second star and lose no hearts for a third. Watch the replay or share a link to the opening position.

Try **Warden’s Trial** at `/bestiary/trial` to play five rounds before taking the oath. Read a mark, check its realm and pick the beast whose blow meets the challenge. Each answer uses the Skirmish forecast. Practice stays in the browser and costs nothing.

The Gate also offers **the Prologue** and a direct path to the oath. **Ysolde**, a grey owl spirit, guides you through thirteen steps from soulstone to first strike. Open the owl and choose *Show me* to find the next control.

In the Hold, check **Today** before riding out. Wake the Root Delver three days running to lift a sheaf, then the Dawn Cauldron six days running to brew it. Keep the page open until each day’s chant lands. Summonings and plunder ripen while you are away. A warband abroad leaves its home exposed.

In the **Sky Atlas**, choose a warden and open the count of hallows and beasts. Tap a portrait or a figure on the isle to see it up close. **Whole isle** pulls back. The Atlas shows the hallows that stand there and the visible beasts stationed at home. A rival’s veiled beasts stay out of sight. If part of an isle is shrouded, **Scry again** checks that isle. **Scry more** continues a paused survey of the sky.

In **Skirmish**, choose **Both** to see the two ranks. Check who guards the mark and how many blows your Wyrm can survive. A clear shot can still leave it within reach of another beast. On a short screen, scroll past the sky to see the forecast and the order together.

## Hearth Games

Choose **Hearth** in the realm menu to see all nine games, or pick a beast or hallow in your Hold and open its game from the card. A finished summoning opens the game, even when the host sleeps. A visiting warden can read about a game. Playing requires your own host and an open soulstone.

| Host | Game | A round at the hearth |
|---|---|---|
| Root Delver | The Amber Thread | Still a path through six thickets so sunlight reaches the amber. |
| Veil Moon | Moonwake | Lead the moon to each bloom and cast a veil to turn the archer’s thorns. |
| Stone Troll | The Long Carry | Choose a load, then push and brake through three fiery crossings. |
| Dawn Cauldron | The Third Simmer | Fill nine orders with Pip before the kettles boil over. |
| Thunder Spire | Stormcall | Call lightning across four realms to repel seven waves. |
| Siren | The Answering Tide | Match each crest to its opposite depth. Revisit a missed phrase. |
| Ley Heart | The Loose Weave | Lead a wisp through the briars to mend five strands. |
| Barrow Vault | Dust of Ages | Guide a golden beetle to reveal a mural without waking the jars. |
| Ward Lantern | The False Flame | Find the lying lamp by its curl, split flame or moon seal. |

Everyone plays the same challenges until midnight UTC. A round already underway keeps its original dawn. **Watch best** plays back today’s best run. **Echo on** lets you race it. Tap **Pause** or press Escape for a rest. The games also pause when you turn your device or leave the tab.

Scores, stars and recorded moves are private to the warden on this browser. A round spends no breath, sends no rites and changes nothing in the Hold. Sharing a link such as `/hearth/?game=amber` opens the current challenge under the recipient’s own unlocks.

## Around the realm

| Where | What |
|---|---|
| The Gate | the tale, the trial, the oath and recent wardens |
| The Borrowed Brood | three practice battles, instant replays and challenge links |
| Hearth Games | nine daily challenges, personal records and echoes |
| The Hold | daily progress, beasts and hallows, rites and chants |
| Bestiary | 22 illustrated entries, summoning previews and practice |
| Sky Atlas | scout recent isles and star wardens in this browser |
| Leyweave | the wellsprings, your shrine, your tithes |
| Skirmish | ride out, mark, unleash, plunder |
| Lantern Watch | see a coven’s shortages, inspect a shrine and review the effect of a new leyline |
| Rookery | coven conversation, direct letters, aid beacons and public Isle Whispers |
| Muster Bell | confirm a raid, answer a call and follow the rider home |
| Eyrie | compare offers and trade eligible beasts with a keeper |
| Oath Book | answer invitations, review rank changes and entrust individual duties |
| Winter Pacts | compare mana rentals, bind a line, extend a pact or end it early |
| Grimoire | search the old tale, the rites and the laws of war |

Open **Coven** to move between the six halls. A promise to help at the Muster Bell does not send a warband or reserve a place. Renting mana begins the clock immediately. Binding the rented line is a separate decision. Check the change per hold before paying.

Your soulstone signs inside the browser. The Rookery asks separately for sign-in and room access. Direct letters are **not end-to-end encrypted**. The service can read them. Public halls and Isle Whispers can be read by rivals. Mute lasts for this session. Block hides a verified sender’s letters and direct invitations on this browser until you unblock them under Direct letters. Never send recovery words in a letter.

## For builders

### Connecting the Rookery

Vite includes the development relay. A static build without a relay still supports practice, browsing, and direct ledger operations. It explains why letters are unavailable and limits the Muster Bell to reports it can verify. For sign-in, the coven must publish its messenger and guild API services.

Run `node relay/relay.mjs 8787` behind a trusted HTTPS endpoint. Set `VITE_RELAY_URL` at **build time** to its origin, and set the relay’s `RELAY_ORIGINS` to the exact game origin. Use `VITE_RELAY_URL=/` only if that origin forwards `/__relay/` to the service. A static file host alone cannot do this. The Pages workflow reads the repository variable `VITE_RELAY_URL`. Sign-in credentials pass through the relay. Keep it under your control. The browser keeps its messenger session in memory.

See [the proving ground](qa/README.md) for local playtests with an isolated ledger and messenger.

How Wyrmhodl binds to the network it plays on, where its engine came from, and how to run it against a private chain: `../wyrmhold-forge/BUILDERS.md`, kept beside this folder.
