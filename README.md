<div align="center">

<img src="./.github/readme-icon.svg" alt="" width="60" height="60">

<h1>VaultEar</h1>

<p align="center">
  <a href="./docs/deploy-vercel.md">Deploy</a>
  ·
  <a href="./docs/self-hosting.md">Self-host</a>
  ·
  <a href="./docs/configuration.md">Configuration</a>
  ·
  <a href="./docs/security.md">Security</a>
  ·
  <a href="./docs/development.md">Development</a>
</p>

[![CI](https://img.shields.io/github/actions/workflow/status/nipv20s/vaultear/ci.yml?branch=main&style=flat-square&label=ci)](https://github.com/nipv20s/vaultear/actions/workflows/ci.yml)
[![License](https://img.shields.io/github/license/nipv20s/vaultear?style=flat-square&label=license&cacheSeconds=3600)](./LICENSE)
![SvelteKit](https://img.shields.io/badge/SvelteKit-3-FF3E00?style=flat-square&logo=svelte&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?style=flat-square&logo=typescript&logoColor=white)
\
[![Deploy with Vercel](https://img.shields.io/badge/Deploy_with_Vercel-000000?style=for-the-badge&logo=vercel&logoColor=white)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fnipv20s%2Fvaultear&project-name=vaultear&repository-name=vaultear&env=AUTH_SECRET,SETUP_TOKEN,STORAGE_DRIVER,S3_ENDPOINT,S3_REGION,S3_BUCKET,S3_ACCESS_KEY_ID,S3_SECRET_ACCESS_KEY&envDescription=Secrets%20and%20Cloudflare%20R2%20storage%20settings&envLink=https%3A%2F%2Fgithub.com%2Fnipv20s%2Fvaultear%2Fblob%2Fmain%2Fdocs%2Fdeploy-vercel.md)
[![Self-host with Docker](https://img.shields.io/badge/Self--host_with_Docker-2496ED?style=for-the-badge&logo=docker&logoColor=white)](./docs/self-hosting.md)

### Your music, your vault, your friends

Upload your own tracks from a phone or a computer, then stream them anywhere, **online or offline**. A private, invite-only music app you host yourself.
</div>

<div align="center">
    <table>
      <tr>
        <td colspan="2">
          <img width="2560" height="1600" alt="The library with a track playing in the player bar" src="./.github/screenshots/library.png" />
        </td>
      </tr>
      <tr>
        <td width="50%">
          <img width="2560" height="1600" alt="Playlists, smart playlists and rule-based suggestions" src="./.github/screenshots/playlists.png" />
        </td>
        <td width="50%">
          <img width="2560" height="1600" alt="The Most Played chart with play counts" src="./.github/screenshots/most-played.png" />
        </td>
      </tr>
    </table>
    <table>
      <tr>
        <td width="33%"><img width="1082" height="2202" alt="The library on a phone, with the mini player" src="./.github/screenshots/phone-library.png" /></td>
        <td width="33%"><img width="1082" height="2202" alt="A playlist on a phone" src="./.github/screenshots/phone-playlist.png" /></td>
        <td width="33%"><img width="1082" height="2202" alt="The Most Played chart on a phone" src="./.github/screenshots/phone-most-played.png" /></td>
      </tr>
    </table>
</div>
<div align="center">
    <sub>
      Mobile-first, and installable to the home screen. All artists and tracks shown are invented.
    </sub>
</div>

> [!IMPORTANT]
> **VaultEar ships no music, and it is not a piracy tool.**
>
> VaultEar stores and streams files its users upload. Whoever runs an instance is responsible for what is uploaded to it.
>
> The optional import plugins are off by default, can only be turned on by the instance owner, and require accepting that responsibility first. Only import content you have the right to download and keep, and follow each site's terms of service.

## Features

- **Upload from anywhere.** MP3, M4A/AAC, FLAC, Ogg/Opus, WAV and WebM, from a phone or a computer. Tags are read in the browser.
- **Stream, seek and keep playing.** A queue, shuffle, repeat and lock-screen controls.
- **Offline.** Download tracks to the device; they play and seek without a connection, and plays sync when you're back online.
- **Smart playlists, no AI.** Rules on genre, artist, year, BPM, length and plays, plus suggestions based on what you play together. Some guesses will miss, and each can be dismissed.
- **Shared playlists.** Share a playlist with the group: friends can play it, download it or save their own copy. VaultEar asks before sharing any private track in it.
- **Most played.** Play counts, all time, last 30 days or this year. A play counts after 30 seconds, or half the track if that's sooner.
- **Invite-only.** One owner and up to 6 invited people, with roles, storage quotas, lock mode, an audit log and a usage panel.
- **Fills in the gaps.** Optional MusicBrainz and Last.fm lookups for missing album, year and genre.
- **Imports.** Optional plugins for YouTube videos and playlists (through yt-dlp, on a [worker you run at home](./worker/README.md)) and the Internet Archive.

## Get started

### Vercel

Free tiers of Vercel, [Turso](https://turso.tech) and [Cloudflare R2](https://developers.cloudflare.com/r2/) cover a small group. Click **Deploy with Vercel** above, then follow the [Vercel guide](./docs/deploy-vercel.md) to connect the database and storage.

### Docker

```sh
git clone https://github.com/nipv20s/vaultear.git && cd vaultear
cp .env.example .env      # set AUTH_SECRET, SETUP_TOKEN and ORIGIN
docker compose up -d
```

Everything lives in `./data`. See [Self-hosting](./docs/self-hosting.md) for reverse proxies, MinIO and the import worker.

### First run

Open `/setup` on your instance, enter your `SETUP_TOKEN`, and create the owner account. Then invite people from **Admin → Invites**.

## Install the app

VaultEar is a web app that installs like a native one:

- **iPhone and iPad:** in Safari, **Share → Add to Home Screen**. Installed, it keeps its downloads.
- **Android:** in Chrome, **⋮ → Install app**.
- **Desktop:** in Chrome or Edge, use the install icon in the address bar.

## Documentation

| Guide | Covers |
| --- | --- |
| [Deploy to Vercel](./docs/deploy-vercel.md) | R2, Turso, environment variables, usage tracking, troubleshooting |
| [Self-hosting](./docs/self-hosting.md) | Docker, Node, reverse proxies, private networks |
| [Configuration](./docs/configuration.md) | Every setting, metadata lookups, import plugins |
| [Security](./docs/security.md) | How VaultEar maps to the OWASP Top 10, and reporting vulnerabilities |
| [Development](./docs/development.md) | Running locally, tests, architecture, contributing |
| [Import worker](./worker/README.md) | Running yt-dlp at home for YouTube imports |

## License

[AGPL-3.0](./LICENSE). If you run a modified VaultEar for other people, you must share your changes with them.
