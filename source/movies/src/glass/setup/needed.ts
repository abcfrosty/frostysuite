import onPhone from '../phone/here';

export const hasStreams = ({ manifest }: Addon) => (manifest.resources ?? []).some((resource) => (typeof resource === 'string' ? resource : resource?.name) === 'stream');

// Whether nothing is there yet that finds films. What Stremio brings along only has free old ones and files on this PC.
export const needsSetup = (profile: Profile | null) => !onPhone && profile !== null && Array.isArray(profile.addons)
    && !profile.addonsLocked && !profile.addons.some((addon) => !addon.flags?.official && hasStreams(addon));

export const hasComet = (profile: Profile) => profile.addons.some(({ manifest }) => /\bcomet\b/i.test(`${manifest.id} ${manifest.name}`));
