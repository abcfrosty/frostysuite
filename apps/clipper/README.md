<p align="center"><img src="../../art/clipper.png" alt="Clipper: Press a key and keep what just happened."></p>

<p align="center">Something good just happened? Press a key and the last moments of your screen and sound are saved as a clip. Clipper also records for as long as you like, takes screenshots you can draw on, and has its own player for cutting clips.</p>

<p align="center"><a href="https://github.com/abcfrosty/frostysuite/releases/latest/download/Frostysuite.exe"><img src="../../art/download.png" width="270" alt="Get Clipper with Frostysuite"></a></p>

<p align="center"><img src="pictures/trim-a-clip.webp" width="100%" alt="Open a clip, drag the ends, done"></p>

<table>
<tr><td width=50% align=center><img src="pictures/save-a-clip.webp" width="100%" alt="Press the key, and the last 30 seconds are saved"><br><sub>Press the key, and the last 30 seconds are saved</sub></td><td width=50% align=center><img src="pictures/clips.png" width="100%" alt="Your clips, the latest one on top"><br><sub>Your clips, the latest one on top</sub></td></tr>
<tr><td width=50% align=center><img src="pictures/full-screen.png" width="100%" alt="Full screen, with the next and previous clip beside Play"><br><sub>Full screen, with the next and previous clip beside Play</sub></td><td width=50% align=center><img src="pictures/screenshot.png" width="100%" alt="A screenshot, with something circled"><br><sub>A screenshot, with something circled</sub></td></tr>
</table>

<p align="center"><img src="../../art/clipper-can.png" alt="Clip and record: Saves the last 15 seconds to 5 minutes, whatever was on your screen: a game, a call, the desktop, Start and stop a full recording with one key, and still save clips meanwhile, Up to 144 frames a second, in small files, with your graphics card doing the work, A small popup shows what was saved, with buttons to copy, trim or find it. Watch and trim: Your clips by day and by game, with search, Drag the ends of the timeline to cut a clip exactly where you want, Full screen, with the next and the previous clip one click away, Copy a clip and paste it straight into a chat. Screenshots: The screen freezes, you drag over the part you want, then copy or save it, Draw on it with eight colors, Works in full screen games too. Sound: Computer sound and microphone each on their own track, and up to three apps on tracks of their own, Stays with the microphone you picked, even when another app switches it. Tidy: Choose the folder and how clips are named, Clean up old clips by age or size if you like. They go to the Recycle Bin"></p>

<details><summary>The same as text</summary>

**Clip and record**
- Saves the last 15 seconds to 5 minutes, whatever was on your screen: a game, a call, the desktop
- Start and stop a full recording with one key, and still save clips meanwhile
- Up to 144 frames a second, in small files, with your graphics card doing the work
- A small popup shows what was saved, with buttons to copy, trim or find it

**Watch and trim**
- Your clips by day and by game, with search
- Drag the ends of the timeline to cut a clip exactly where you want
- Full screen, with the next and the previous clip one click away
- Copy a clip and paste it straight into a chat

**Screenshots**
- The screen freezes, you drag over the part you want, then copy or save it
- Draw on it with eight colors
- Works in full screen games too

**Sound**
- Computer sound and microphone each on their own track, and up to three apps on tracks of their own
- Stays with the microphone you picked, even when another app switches it

**Tidy**
- Choose the folder and how clips are named
- Clean up old clips by age or size if you like. They go to the Recycle Bin

## Keys

| What | Key |
|---|---|
| Save a clip | **Alt + F8** |
| Start or stop recording | **Alt + F6** |
| Take a screenshot | **Print Screen** |
| Open or close Clipper | **Alt + F7** |

</details>

## Install

1. Download [Frostysuite](https://github.com/abcfrosty/frostysuite/releases/latest/download/Frostysuite.exe) and open it.
2. Tick **Clipper** in Frostysuite.
3. Clipper records with [OBS Studio](https://obsproject.com/), which is free. If you don't have it, Frostysuite gets it and opens its setup.
4. Done. Clipper starts with Windows and keeps the last moments ready from then on.

Windows may warn you the first time, because the apps are not signed yet. Click **More info**, then **Run anyway**. If Windows Security removes a file, that is a guess about a program it has not seen before. The full source of Frostysuite and Movies is here to check. If you trust it, allow the file under **Protection history** and press Install again.

## Good to know

- Clipper uses OBS Studio in the background. If you also stream with OBS, Clipper waits while you are live and carries on afterwards.
- Trimming needs ffmpeg, which is free too. You can get it with `winget install ffmpeg`.
- In a few games that take over the whole screen, the popup can't show on top. The clip is saved anyway. Borderless full screen avoids it.
- All keys can be changed in the settings.
- Clipper is not made by OBS.

<sub>Free to use. The source of Clipper is not public.</sub>

<p align="center"><a href="../../">All apps of Frostysuite</a> &nbsp;·&nbsp; <a href="changes.md">What changed</a></p>
