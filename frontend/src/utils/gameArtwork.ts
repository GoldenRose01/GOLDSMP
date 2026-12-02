export interface GameArtSpec {
  title: string;
  badge: string;
  accent: string;
  secondary: string;
  bgImageUrl?: string;
  bgSvgDataUri: string;
}

function encodeSvg(svg: string): string {
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg.trim())}`;
}

function steamHeader(storeAppId: number): string {
  return `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${storeAppId}/header.jpg`;
}

const STEAM_GAME_IMAGES: Array<{ match: string; appId: number; title: string; badge: string; accent: string }> = [
  { match: 'palworld', appId: 1623730, title: 'Palworld Dedicated', badge: 'STEAMCMD • 2394010', accent: '#38bdf8' },
  { match: 'valheim', appId: 892970, title: 'Valheim Dedicated', badge: 'VIKING REALM • 896660', accent: '#f97316' },
  { match: 'cs2', appId: 730, title: 'Counter-Strike 2', badge: 'SOURCE 2 • TICK 128', accent: '#f59e0b' },
  { match: 'cs-16', appId: 10, title: 'Counter-Strike 1.6', badge: 'HLDS • APPID 90', accent: '#f59e0b' },
  { match: 'steam-rust', appId: 252490, title: 'Rust Survival', badge: 'OXIDE / UMOD • 258550', accent: '#ea580c' },
  { match: 'terraria', appId: 105600, title: 'Terraria / tModLoader', badge: 'TMODLOADER • 1281930', accent: '#22c55e' },
  { match: 'abiotic-factor', appId: 427410, title: 'Abiotic Factor', badge: 'STEAMCMD • 2857200', accent: '#38bdf8' },
  { match: 'american-truck', appId: 270880, title: 'American Truck Simulator', badge: 'CONVOY • 2239530', accent: '#f59e0b' },
  { match: 'euro-truck', appId: 227300, title: 'Euro Truck Simulator 2', badge: 'CONVOY • 1948160', accent: '#38bdf8' },
  { match: 'ark-survival-ascended', appId: 2399830, title: 'ARK: Survival Ascended', badge: 'UE5 • 2430930', accent: '#38bdf8' },
  { match: 'ark-survival-evolved', appId: 346110, title: 'ARK: Survival Evolved', badge: 'STEAMCMD • 376030', accent: '#22c55e' },
  { match: 'arma-3', appId: 107410, title: 'Arma 3', badge: 'TACTICAL • 233780', accent: '#84cc16' },
  { match: 'arma-reforger', appId: 1874880, title: 'Arma Reforger', badge: 'ENFUSION • 1874900', accent: '#84cc16' },
  { match: 'assetto-corsa-comp', appId: 805550, title: 'Assetto Corsa Competizione', badge: 'GT3/GT4 • 1430110', accent: '#ef4444' },
  { match: 'assetto-corsa', appId: 244210, title: 'Assetto Corsa', badge: 'SIM RACING • 302550', accent: '#ef4444' },
  { match: 'cod4', appId: 7940, title: 'Call of Duty 4: MW', badge: 'COD4X • 28960', accent: '#22c55e' },
  { match: 'cod-bo2', appId: 202970, title: 'CoD: Black Ops II', badge: 'PLUTONIUM • 4976', accent: '#f97316' },
  { match: 'conan-exiles', appId: 440900, title: 'Conan Exiles Enhanced', badge: 'STEAMCMD • 443030', accent: '#f59e0b' },
  { match: 'core-keeper', appId: 1621690, title: 'Core Keeper', badge: 'SANDBOX • 1963720', accent: '#38bdf8' },
  { match: 'dayz', appId: 221100, title: 'DayZ (Stable)', badge: 'SURVIVAL • 223350', accent: '#ef4444' },
  { match: 'dont-starve', appId: 322330, title: "Don't Starve Together", badge: 'KLEI • 343050', accent: '#f59e0b' },
  { match: 'eco', appId: 382310, title: 'Eco', badge: 'CIVILIZATION • 739590', accent: '#22c55e' },
  { match: 'empyrion', appId: 383120, title: 'Empyrion Galactic Survival', badge: 'SCI-FI • 530870', accent: '#38bdf8' },
  { match: 'enshrouded', appId: 1203620, title: 'Enshrouded', badge: 'SURVIVAL RPG • 2278520', accent: '#f97316' },
  { match: 'factorio', appId: 427520, title: 'Factorio', badge: 'FACTORY • 427520', accent: '#f59e0b' },
  { match: 'farming-sim-25', appId: 2300320, title: 'Farming Simulator 25', badge: 'DEDICATED • 8080', accent: '#22c55e' },
  { match: 'farming-sim-22', appId: 1248130, title: 'Farming Simulator 22', badge: 'DEDICATED • 8080', accent: '#22c55e' },
  { match: 'fivem', appId: 271590, title: 'FiveM - GTA V Server', badge: 'FXSERVER • 30120', accent: '#f97316' },
  { match: 'foundry', appId: 983870, title: 'FOUNDRY', badge: 'FACTORY • 2915550', accent: '#f59e0b' },
  { match: 'garrys-mod', appId: 4000, title: "Garry's Mod (64 Bit)", badge: 'SOURCE • 4020', accent: '#38bdf8' },
  { match: 'ground-branch', appId: 16900, title: 'Ground Branch', badge: 'TACTICAL • 476400', accent: '#f59e0b' },
  { match: 'half-life-2', appId: 320, title: 'Half-Life 2: Deathmatch', badge: 'SOURCE • 232370', accent: '#f97316' },
  { match: 'holdfast', appId: 589290, title: 'Holdfast: Nations At War', badge: 'STEAMCMD • 1244320', accent: '#f5b932' },
  { match: 'humanitz', appId: 2728330, title: 'HumanitZ', badge: 'SURVIVAL • 2728330', accent: '#ef4444' },
  { match: 'icarus', appId: 1149460, title: 'Icarus', badge: 'SURVIVAL • 2089300', accent: '#38bdf8' },
  { match: 'insurgency-sandstorm', appId: 581320, title: 'Insurgency: Sandstorm', badge: 'TACTICAL • 581330', accent: '#f59e0b' },
  { match: 'killing-floor-2', appId: 232090, title: 'Killing Floor 2', badge: 'CO-OP • 232130', accent: '#ef4444' },
  { match: 'kissmp', appId: 284160, title: 'KissMP (BeamNG.drive)', badge: 'BEAMNG • 3698', accent: '#f97316' },
  { match: 'left-4-dead-2', appId: 550, title: 'Left 4 Dead 2', badge: 'SOURCE • 222860', accent: '#22c55e' },
  { match: 'longvinter', appId: 1635450, title: 'Longvinter', badge: 'SANDBOX • 1639880', accent: '#38bdf8' },
  { match: 'mindustry', appId: 1127400, title: 'Mindustry', badge: 'FACTORY TD • 6567', accent: '#f5b932' },
  { match: 'mordhau', appId: 629760, title: 'Mordhau', badge: 'MEDIEVAL • 629800', accent: '#ef4444' },
  { match: 'bannerlord', appId: 261550, title: 'Mount & Blade II: Bannerlord', badge: 'MEDIEVAL • 1863440', accent: '#f5b932' },
  { match: 'mta-sa', appId: 12120, title: 'Multi Theft Auto: SA', badge: 'MTA:SA • 22003', accent: '#f59e0b' },
];

export function getGameArt(templateId: string, category?: string): GameArtSpec {
  const id = (templateId || '').toLowerCase();

  // 1. Horizon MC (Rust 26.3)
  if (id.includes('horizon') || category === 'horizon') {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 320"><circle cx="465" cy="115" r="78" fill="#f5b932" fill-opacity="0.22"/></svg>`;
    return {
      title: 'Horizon MC (Rust 26.3)',
      badge: 'RUST NATIVE ENGINE',
      accent: '#f5b932',
      secondary: '#ea580c',
      bgImageUrl: 'https://www.minecraft.net/content/dam/minecraftnet/games/minecraft/key-art/Vanilla_bundle_2.png',
      bgSvgDataUri: encodeSvg(svg),
    };
  }

  // 2. Minecraft Java / Bedrock / Proxies / Luanti
  if (id.includes('minecraft') || id.includes('geyser') || id.includes('minekube') || id.includes('luanti') || category === 'minecraft') {
    const isBedrock = id.includes('bedrock');
    const isProxy = id.includes('bungee') || id.includes('geyser') || id.includes('minekube');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 320"><rect x="380" y="90" width="120" height="120" rx="14" fill="#22c55e" fill-opacity="0.2"/></svg>`;
    return {
      title: isBedrock ? 'Minecraft Bedrock' : isProxy ? 'Minecraft Proxy / Bridge' : id.includes('luanti') ? 'Luanti (Minetest)' : 'Minecraft Java',
      badge: isBedrock ? 'BEDROCK UDP' : isProxy ? 'NETWORK PROXY' : 'PAPER / FABRIC / MODS',
      accent: '#22c55e',
      secondary: '#eab308',
      bgImageUrl: 'https://www.minecraft.net/content/dam/minecraftnet/games/minecraft/key-art/Vanilla_bundle_2.png',
      bgSvgDataUri: encodeSvg(svg),
    };
  }

  // 3. Hytale
  if (id.includes('hytale')) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 320"><circle cx="450" cy="160" r="90" fill="#38bdf8" fill-opacity="0.2"/></svg>`;
    return {
      title: 'Hytale Dedicated',
      badge: 'HYTALE SERVER',
      accent: '#38bdf8',
      secondary: '#f5b932',
      bgImageUrl: 'https://img.youtube.com/vi/o77MzDQT1cg/maxresdefault.jpg',
      bgSvgDataUri: encodeSvg(svg),
    };
  }

  // 4. SteamCMD & Dedicated Game Catalog
  for (const entry of STEAM_GAME_IMAGES) {
    if (id.includes(entry.match)) {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 320"><circle cx="455" cy="160" r="85" fill="${entry.accent}" fill-opacity="0.18"/></svg>`;
      return {
        title: entry.title,
        badge: entry.badge,
        accent: entry.accent,
        secondary: '#f5b932',
        bgImageUrl: steamHeader(entry.appId),
        bgSvgDataUri: encodeSvg(svg),
      };
    }
  }

  // 5. GitHub Web Service / Auto-Deployer
  if (id.includes('github') || id.includes('webservice') || category === 'webservice') {
    const svg = `
      <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 320">
        <circle cx="465" cy="155" r="86" fill="#38bdf8" fill-opacity="0.14" stroke="#f5b932" stroke-opacity="0.45" stroke-width="2.5"/>
        <ellipse cx="465" cy="155" rx="44" ry="86" fill="none" stroke="#38bdf8" stroke-opacity="0.35" stroke-width="2"/>
        <line x1="379" y1="155" x2="551" y2="155" stroke="#38bdf8" stroke-opacity="0.35" stroke-width="2"/>
      </svg>
    `;
    return {
      title: 'GitHub Web Service',
      badge: 'AUTO-CLONE & DEPLOY',
      accent: '#38bdf8',
      secondary: '#f5b932',
      bgSvgDataUri: encodeSvg(svg),
    };
  }

  // 6. Runtimes, Databases & Generic Native
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 320">
      <polygon points="455,62 538,110 538,206 455,254 372,206 372,110" fill="#38bdf8" fill-opacity="0.16" stroke="#f5b932" stroke-opacity="0.45" stroke-width="2.5"/>
      <circle cx="455" cy="158" r="38" fill="none" stroke="#38bdf8" stroke-opacity="0.45" stroke-width="2"/>
    </svg>
  `;
  const title = id.includes('python')
    ? 'Python 3 Service'
    : id.includes('node')
    ? 'Node.js Runtime'
    : id.includes('bun')
    ? 'Bun Runtime'
    : id.includes('deno')
    ? 'Deno Runtime'
    : id.includes('go')
    ? 'Go Binary'
    : id.includes('java')
    ? 'Java App'
    : id.includes('dotnet')
    ? '.NET Runtime'
    : id.includes('mariadb')
    ? 'MariaDB'
    : id.includes('mongo')
    ? 'MongoDB'
    : id.includes('code-server')
    ? 'VS Code Web'
    : 'Native Binary';

  return {
    title,
    badge: 'NATIVE PROCESS',
    accent: '#38bdf8',
    secondary: '#f5b932',
    bgSvgDataUri: encodeSvg(svg),
  };
}
