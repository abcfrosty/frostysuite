// Cinemeta posters, backgrounds and logos share one address scheme, so the wide picture
// of a library item can be named from its poster. Other addons keep their own poster.
const POSTER = /^(https:\/\/images\.metahub\.space)\/poster\/[^/]+\/([^/]+)\/img/;
const BACKGROUND = /^(https:\/\/images\.metahub\.space\/background)\/[^/]+\//;

export const getWidePoster = (poster: string | null | undefined) => {
    const [, host, id] = POSTER.exec(poster ?? '') ?? [];
    return id ? {
        src: `${host}/background/small/${id}/img`,
        srcSet: `${host}/background/small/${id}/img 1x, ${host}/background/medium/${id}/img 2x`,
    } : null;
};

export const getSmallBackground = (background: string | null | undefined) => background?.replace(BACKGROUND, '$1/small/') ?? null;
