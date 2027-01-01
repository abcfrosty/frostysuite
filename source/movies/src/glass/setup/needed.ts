import onPhone from '../phone/here';

export const hasStreams = ({ manifest }: Addon) => (manifest.resources ?? []).some((resource) => (typeof resource === 'string' ? resource : resource?.name) === 'stream');

// Whether nothing is there yet that finds films. What Stremio brings along only has free old ones and files on this PC.
export const needsSetup = (profile: Profile | null) => !onPhone && profile !== null && Array.isArray(profile.addons)
    && !profile.addonsLocked && !profile.addons.some((addon) => !addon.flags?.official && hasStreams(addon));

const isComet = ({ manifest }: Addon) => /\bcomet\b/i.test(`${manifest.id} ${manifest.name}`);

// Comet keeps its settings in its address. Without a service in there it only knows what people share with each other.
const isPlain = ({ transportUrl }: Addon) => {
    try {
        const settings = JSON.parse(atob(decodeURIComponent(new URL(transportUrl).pathname.split('/')[1])));
        return settings.enableTorrent === true && !settings.debridApiKey && Array.isArray(settings.debridServices) && settings.debridServices.length === 0;
    } catch {
        return false;
    }
};

// The Comet that was added without a key, if it is the only one.
export const getPlainComet = (profile: Profile) => {
    const comets = profile.addons.filter(isComet);
    return comets.length > 0 && comets.every(isPlain) ? comets[0] : null;
};

export const hasComet = (profile: Profile) => profile.addons.some(isComet);
