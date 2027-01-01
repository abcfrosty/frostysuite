// Stremio's own choice of video player, plus one case it leaves out: in the Windows app it always goes through
// the streaming server, so without one even a plain link "is not supported". The browser players do have a way
// for that, and the Windows player gets the same one. Torrents still need the server.
// webpack.config.js puts this in the place of the original.
const selectVideoImplementation = require('@stremio/stremio-video/src/StremioVideo/selectVideoImplementation');
const ShellVideo = require('@stremio/stremio-video/src/ShellVideo');
const withHTMLSubtitles = require('@stremio/stremio-video/src/withHTMLSubtitles');
const withVideoParams = require('@stremio/stremio-video/src/withVideoParams');

// The Windows player says that the video changed, but not to which one: the streaming server part adds that.
function ShellVideoWithStream(options) {
    const video = new ShellVideo(options);
    let stream = null;
    video.on('error', (error) => {
        if (error.critical) stream = null;
    });
    this.on = (eventName, listener) => video.on(eventName, eventName === 'propValue' || eventName === 'propChanged' ?
        (propName, propValue) => listener(propName, propName === 'stream' ? stream : propValue)
        :
        listener
    );
    this.dispatch = (action) => {
        if (action?.type === 'command') {
            if (action.commandName === 'load') stream = action.commandArgs?.stream ?? null;
            if (action.commandName === 'unload' || action.commandName === 'destroy') stream = null;
        }
        video.dispatch(action);
    };
}
ShellVideoWithStream.canPlayStream = ShellVideo.canPlayStream;
ShellVideoWithStream.manifest = ShellVideo.manifest;

const DirectShellVideo = withVideoParams(withHTMLSubtitles(ShellVideoWithStream));

module.exports = (args, options) => {
    const { stream, streamingServerURL } = args;
    const casting = !!options.chromecastTransport && options.chromecastTransport.getCastState() === window.cast.framework.CastState.CONNECTED;
    const direct = !casting && options.shellTransport && typeof streamingServerURL !== 'string' &&
        typeof stream?.url === 'string' && /^https?:/.test(stream.url) &&
        typeof stream.externalUrl !== 'string' && typeof stream.ytId !== 'string';
    return direct ? DirectShellVideo : selectVideoImplementation(args, options);
};
