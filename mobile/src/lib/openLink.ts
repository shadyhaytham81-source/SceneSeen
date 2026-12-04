import * as WebBrowser from 'expo-web-browser';

/** A brand's shop opens in a sheet, so closing it brings the viewer back to their results. */
export const openLink = (url: string) => WebBrowser.openBrowserAsync(url);
