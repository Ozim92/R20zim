# Roll20 Handout JSON

A standalone Tampermonkey userscript for GMs. It adds **JSON ↓** (export) and **JSON ↑** (restore) to each Roll20 Journal handout. It does not require betteR20 or a paid Mod API, and includes no 5etools data.

## Install and test

1. Disable the old customized betteR20 script first to avoid duplicate buttons. The original betteR20 is optional.
2. Create a new script in Tampermonkey and paste the contents of `roll20-handout-json.user.js`. Save, then reload the Roll20 editor as GM.
3. Test on a disposable handout first: export it, edit the notes, restore the backup, then reopen the handout to verify.

Exports include GM notes. **Keep backup files private** and import only files you trust. Import replaces the note fields included in the file after confirmation. The target handout keeps its name, ID and sharing settings. Restoring strips unsupported HTML and custom inline styling; it isn't a pixel-perfect backup. Automatic updates are disabled.

The import accepts backups exported by the older custom build as well as this standalone version. The userscript uses the same Roll20 editor integration as the original handout tool; compatibility with the current live editor still needs the test above.

## Credits

This workflow came from our local customization of [betteR20](https://github.com/TheGiddyLimit/betterR20). Credit to [TheGiddyLimit](https://github.com/TheGiddyLimit), [DeathStalker471](https://github.com/DeathStalker471/betterR20) and the betteR20 contributors for the original project and its Jumpgate work. This is an independent add-on, not an official Roll20 or betteR20 release.

