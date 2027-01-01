export type MediaLibrary = "azure" | "local";

const sourceKey = "mediawebapp-library";
const urlKey = "mediawebapp-mediaserver-url";
const defaultUrl = "http://localhost:8082";

export function GetMediaLibrary(): MediaLibrary {
    return typeof(Storage) !== "undefined" && localStorage.getItem(sourceKey) === "local" ? "local" : "azure";
}

export function GetMediaServerUrl(): string {
    return typeof(Storage) !== "undefined" ? localStorage.getItem(urlKey) || defaultUrl : defaultUrl;
}

export function SetMediaLibrary(source: MediaLibrary, serverUrl: string): void {
    const url = new URL(serverUrl);
    if((url.protocol !== "http:" && url.protocol !== "https:") ||
        url.username || url.password || url.search || url.hash)
        throw new Error("Invalid media server URL.");
    if(typeof(Storage) === "undefined")
        throw new Error("Browser storage is unavailable.");
    localStorage.setItem(urlKey, url.href.replace(/\/+$/, ""));
    localStorage.setItem(sourceKey, source);
}

export function GetLibraryFile(file: string, library: MediaLibrary = GetMediaLibrary()): string {
    return library === "local" ? GetMediaServerUrl().replace(/\/+$/, "") + "/" + file : file;
}
