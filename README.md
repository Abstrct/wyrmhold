# Wyrmhodl

*When the sky broke, alpha fell like rain.*

Wyrmhodl is a sky-realm of floating isles above a sea of cloud. Bind a soulstone, swear to a coven, seek your isle and hatch your Elder Wyrm. Delve wildroot from your isle's marrow and brew it into **alpha**, the first light: it wakes your springs, calls beasts out of the circle, and once brewed can never be stolen. Then read the sky, ride out, and take what other wardens leave unbrewed.

Every warden you meet is a real player, and every rite you speak is sealed with your own soulstone and written into the ledger.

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

Start with **Warden’s Trial** at `/bestiary/trial` to play five rounds before taking the oath. Read a mark, check its realm and pick the beast whose blow meets the challenge. Each answer uses the Skirmish forecast. Practice stays in the browser and costs nothing.

The Gate also offers **the Prologue** and a direct path to the oath. **Ysolde**, a grey owl spirit, guides you through thirteen steps from soulstone to first strike. Open the owl and choose *Show me* to find the next control.

In the Hold, check **Today** before riding out. Wake the Root Delver three days running to lift a sheaf, then the Dawn Cauldron six days running to brew it. Keep the page open until each day’s chant lands. Summonings and plunder ripen while you are away. A warband abroad leaves its home exposed.

In the **Sky Atlas**, choose a warden and open the count of hallows and beasts. Tap a portrait or a figure on the isle to see it up close. **Whole isle** pulls back. The Atlas shows the hallows that stand there and the visible beasts stationed at home. A rival’s veiled beasts stay out of sight. If part of an isle is shrouded, **Scry again** checks that isle. **Scry more** continues a paused survey of the sky.

In **Skirmish**, choose **Both** to see the two ranks. Check who guards the mark and how many blows your Wyrm can survive. A clear shot can still leave it within reach of another beast. On a short screen, scroll past the sky to see the forecast and the order together.

| Where | What |
|---|---|
| The Gate | the tale, the trial, the oath and recent wardens |
| The Hold | daily progress, beasts and hallows, rites and chants |
| Bestiary | 22 illustrated entries, summoning previews and practice |
| Sky Atlas | scout recent isles and star wardens in this browser |
| Leyweave | the wellsprings, your shrine, your tithes |
| Skirmish | ride out, mark, unleash, plunder |
| Grimoire | search the old tale, the rites and the laws of war |

Your soulstone stays sealed in your browser. Wyrmhodl only ever asks it to set its seal on a rite.

## For builders

How Wyrmhodl binds to the network it plays on, where its engine came from, and how to run it against a private chain: `../wyrmhold-forge/BUILDERS.md`, kept beside this folder.
