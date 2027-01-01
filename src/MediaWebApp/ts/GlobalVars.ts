
import { isNullOrUndefined, isNullOrUndefinedOrEmpty} from "./Common";
import {IMediaObject} from "./IMediaObject";
import { MediaObject } from "./MediaObject";
import { Playlist } from "./Playlist";

export {}
declare global {
    interface Window {
        RenderMusicPage: any; 
        RenderPhotoPage: any; 
        RenderTVPage: any; 
        RenderVideoPage: any; 
        RenderFavoritePage: any; 
        RenderRadioPage: any; 
        RenderHomePage: any;
        RenderSettingPage : any;
        RenderSearchPage : any;
        InitializeMediaApp: any;
        PlaylistSelectionChanged: any; 
        ColorSelectionChanged: any; 
        LanguageSelectionChanged: any; 
        ExportCurrentPlaylist: any;
        ImportCurrentPlaylist: any;
        ChangeFavoritePlaylistItem: (index: number, action: "up" | "down" | "remove" | "undo") => void;
        SlideShowPeriodChanged: any; 
        FullscreenInactivityPeriodChanged: any;
        MiniPlayerDisplayPeriodChanged: any;
        PaginationChanged: any; 
        UpdateTabBar: any; 
        UpdateMenuBar: any;
    }
}

    
/*
const { BlobServiceClient } = require("@azure/storage-blob");
*/

/**
 * Media playback mode
 */
export enum MediaPlaybackMode {
    NoLoop,
    Loop,
    PlaylistLoop,
    PlaylistOnce
}
export class  GlobalVars {
private static readonly supportedLanguages:string[] = ["en","fr","de","it","pt","es"];
protected static  globalPlaybackLoop:MediaPlaybackMode = MediaPlaybackMode.Loop;
protected static  globalLanguage:string = "en";
private static  globalColor:string = "blue";
private static  globalAccount:string = "mediacloud";
private static  globalSAS:string = "sv=2019-10-10&ss=b to becompleted";
private static  globalContainer:string = "music";
private static  globalFolder:string = "";
private static  globalMenuType:string = "Music";
private static  globalCancellationToken:boolean = false;
private static  globalElementPerPage = 12;
private static  globalSlideShowPeriod = 3000;
private static  globalFullscreenInactivityPeriod = 2000;
private static  globalMiniPlayerDisplayPeriod = 10000;
private static  globalFavoritePlaylists:IMediaObject|null = null;
private static  globalCurrentFavoritePlaylistName:string = "Default";
private static  globalVersion:string = "2027-01-01.211645";
private static  globalTitle:string = "MWA";

public static GetGlobalVersion():string {
    return this.globalVersion;
}
public static GetGlobalTitle():string {
    return this.globalTitle;
}

public static ClearData()
{
    if (typeof(Storage) !== "undefined"){
        localStorage.removeItem("mediawebapp-favoritestring");
        localStorage.removeItem("mediawebapp-currentfavoriteplaylistname");
        localStorage.removeItem("mediawebapp-pagination");
        localStorage.removeItem("mediawebapp-slideshowperiod");
        localStorage.removeItem("mediawebapp-fullscreeninactivityperiod");
        localStorage.removeItem("mediawebapp-miniplayerdisplayperiod");
        localStorage.removeItem("mediawebapp-language");
        localStorage.removeItem("mediawebapp-color");         
        localStorage.removeItem("mediawebapp-account"); 
        localStorage.removeItem("mediawebapp-sas"); 
        localStorage.removeItem("mediawebapp-container"); 
        localStorage.removeItem("mediawebapp-folder");
        localStorage.removeItem("mediawebapp-menutype"); 
        localStorage.removeItem("mediawebapp-library");
        localStorage.removeItem("mediawebapp-mediaserver-url");
    }
    this.globalMiniPlayerDisplayPeriod = 10000;
}
public static  GetGlobalFavoritePlaylists():IMediaObject|null { 
    if (typeof(Storage) !== "undefined"){
        var value:string|null = localStorage.getItem("mediawebapp-favoritestring");        
        if(value){
            var list:IMediaObject = MediaObject.Deserialize(value);
            if(isNullOrUndefined(list)){
                list = new Playlist("Favorite","Favorites Playlists","","assets/img/Playlist.png","","");
                list.AddChild(new Playlist("Default","Default Favorites Playlist","","","",""));
                GlobalVars.SetGlobalCurrentFavoritePlaylistName("Default");
            }            
            GlobalVars.SetGlobalFavoritePlaylists(list)
        }
        else{
            var list:IMediaObject = new Playlist("Favorite","Favorites Playlists","","assets/img/Playlist.png","","");
            list.AddChild(new Playlist("Default","Default Favorites Playlist","","","",""));
            GlobalVars.SetGlobalCurrentFavoritePlaylistName("Default");
            GlobalVars.SetGlobalFavoritePlaylists(list)
        }
    } 
    return this.globalFavoritePlaylists;
};
public static  GetGlobalCurrentFavoritePlaylistName():string { 
    if (typeof(Storage) !== "undefined"){
        let value:string|null = localStorage.getItem("mediawebapp-currentfavoriteplaylistname"); 
        if(value)
            GlobalVars.SetGlobalCurrentFavoritePlaylistName(value);
    }
    return this.globalCurrentFavoritePlaylistName;
};

public static  GetGlobalPlaybackLoop():MediaPlaybackMode { 
    var mode:string|null = "Loop";
    var result:MediaPlaybackMode = MediaPlaybackMode.Loop;
    if (typeof(Storage) !== "undefined") 
        mode = localStorage.getItem("mediawebapp-mode")
    if(mode == "Loop")
        result = MediaPlaybackMode.Loop; 
    if(mode == "NoLoop")
        result = MediaPlaybackMode.NoLoop; 
    if(mode == "PlaylistLoop")
        result = MediaPlaybackMode.PlaylistLoop;
    if(mode == "PlaylistOnce")
        result = MediaPlaybackMode.PlaylistOnce;
    this.globalPlaybackLoop = result;
    return this.globalPlaybackLoop;
};
public static  GetGlobalPagination():number { 
    if (typeof(Storage) !== "undefined"){
        var value:string|null = localStorage.getItem("mediawebapp-pagination");
        if(value){
            GlobalVars.SetGlobalPagination(parseInt(value))
        }
    } 
    return this.globalElementPerPage;
};
public static  GetGlobalSlideShowPeriod():number { 
    if (typeof(Storage) !== "undefined"){
        var value:string|null = localStorage.getItem("mediawebapp-slideshowperiod");
        if(value){
            GlobalVars.SetGlobalSlideShowPeriod(parseInt(value))
        }
    } 
    return this.globalSlideShowPeriod;
};
public static GetGlobalFullscreenInactivityPeriod(): number {
    if (typeof(Storage) !== "undefined") {
        const value = localStorage.getItem("mediawebapp-fullscreeninactivityperiod");
        if(value)
            GlobalVars.SetGlobalFullscreenInactivityPeriod(parseInt(value));
    }
    return this.globalFullscreenInactivityPeriod;
};

public static GetGlobalMiniPlayerDisplayPeriod(): number {
    if (typeof(Storage) !== "undefined") {
        const value = localStorage.getItem("mediawebapp-miniplayerdisplayperiod");
        if(value)
            GlobalVars.SetGlobalMiniPlayerDisplayPeriod(Number(value));
    }
    return this.globalMiniPlayerDisplayPeriod;
};

private static GetBrowserLanguage():string {
    if(typeof(navigator) === "undefined" || !navigator.language)
        return "en";
    const language = navigator.language.trim().toLowerCase().split(/[-_]/, 1)[0];
    return this.supportedLanguages.indexOf(language) >= 0 ? language : "en";
}

public static  GetGlobalLanguage():string { 
    let storedLanguage:string|null = null;
    if (typeof(Storage) !== "undefined")
        storedLanguage = localStorage.getItem("mediawebapp-language");
    if(storedLanguage && this.supportedLanguages.indexOf(storedLanguage) >= 0) {
        this.globalLanguage = storedLanguage;
    }
    else {
        const language = this.GetBrowserLanguage();
        this.globalLanguage = language;
        if (typeof(Storage) !== "undefined")
            localStorage.setItem("mediawebapp-language", language);
    }
    return this.globalLanguage;
};
public static  GetGlobalColor():string { 
    if (typeof(Storage) !== "undefined"){
        let s:string|null = localStorage.getItem("mediawebapp-color")
        if(s)
            GlobalVars.SetGlobalColor(s)
    } 
    return this.globalColor;
};
public static  GetGlobalAccount():string { 
    if (typeof(Storage) !== "undefined"){
        var value:string|null = localStorage.getItem("mediawebapp-account") 
        if(value){
            GlobalVars.SetGlobalAccount(value);
        }
    }
    return this.globalAccount;
};
public static  GetGlobalSAS():string { 
    if (typeof(Storage) !== "undefined"){ 
        var value:string|null = localStorage.getItem("mediawebapp-sas") 
        if(value){
            GlobalVars.SetGlobalSAS(value);
        }
    }
    return this.globalSAS;
};
public static  GetGlobalContainer():string { 
    if (typeof(Storage) !== "undefined") {
        var value:string|null = localStorage.getItem("mediawebapp-container") 
        if(value){
            GlobalVars.SetGlobalContainer(value);
        }
    }
    return this.globalContainer;
};
public static  GetGlobalFolder():string { 
    if (typeof(Storage) !== "undefined") {
        var value:string|null = localStorage.getItem("mediawebapp-folder") 
        if(value){
            GlobalVars.SetGlobalFolder(value);
        }
    }
    return this.globalFolder;
};
public static  GetGlobalMenuType():string { 
    if (typeof(Storage) !== "undefined") {
        var value:string|null = localStorage.getItem("mediawebapp-menutype") 
        if(value){
            GlobalVars.SetGlobalMenuType(value);
        }
    }
    return this.globalMenuType;
};
public static  GetCancellationToken():boolean { 
    return this.globalCancellationToken;
};

public static  SetGlobalFavoritePlaylists(value:IMediaObject){
    if (typeof(Storage) !== "undefined") {
        if(isNullOrUndefined(value)){
            value = new Playlist("Favorite","Favorites Playlists","","assets/img/Playlist.png","","");
            value.AddChild(new Playlist("Default","Default Favorites Playlist","","","",""));
            GlobalVars.SetGlobalCurrentFavoritePlaylistName("Default");
        }
        let s:string|null = MediaObject.Serialize(value)
        if(s)
            localStorage.setItem("mediawebapp-favoritestring",s);
    }
    if(!isNullOrUndefined(value)){
        var defaultvalue = GlobalVars.GetGlobalCurrentFavoritePlaylistName();
        var found:boolean = false;
        for(var i:number = 0; i < value.GetChildrenLength();i++)
        {
            let mo = value.GetChildWithIndex(i)
            if(mo)
                if(mo.GetName() == defaultvalue){
                        found = true;
                        break;
                    }
        }
        if(found == false)
        {
            if(value.GetChildrenLength()>0){
                let mo = value.GetChildWithIndex(0)
                if(mo)
                    GlobalVars.SetGlobalCurrentFavoritePlaylistName(mo.GetName());
            }
            else
                GlobalVars.SetGlobalCurrentFavoritePlaylistName("");
        }
    }

    this.globalFavoritePlaylists = value;
};
public static  SetGlobalCurrentFavoritePlaylistName(value:string){
    if (typeof(Storage) !== "undefined") 
        localStorage.setItem("mediawebapp-currentfavoriteplaylistname",value);
    this.globalCurrentFavoritePlaylistName = value;
};
public static  SetGlobalPlaybackLoop(value:MediaPlaybackMode){
    var mode = "Loop";
    if(value == MediaPlaybackMode.Loop)
        mode = "Loop";
    if(value == MediaPlaybackMode.NoLoop)
        mode = "NoLoop";
    if(value == MediaPlaybackMode.PlaylistLoop)
        mode = "PlaylistLoop";
    if(value == MediaPlaybackMode.PlaylistOnce)
        mode = "PlaylistOnce";
        
    if (typeof(Storage) !== "undefined") 
        localStorage.setItem("mediawebapp-mode",mode);
    this.globalPlaybackLoop = value;
};
public static  SetGlobalPagination(value:number){
    if (typeof(Storage) !== "undefined") 
        localStorage.setItem("mediawebapp-pagination",value.toString());
    this.globalElementPerPage = value;
};
public static  SetGlobalSlideShowPeriod(value:number){
    if (typeof(Storage) !== "undefined") 
        localStorage.setItem("mediawebapp-slideshowperiod",value.toString());
    this.globalSlideShowPeriod = value;
};
public static SetGlobalFullscreenInactivityPeriod(value:number): void {
    if (typeof(Storage) !== "undefined")
        localStorage.setItem("mediawebapp-fullscreeninactivityperiod", value.toString());
    this.globalFullscreenInactivityPeriod = value;
};
public static SetGlobalMiniPlayerDisplayPeriod(value:number): void {
    if(!Number.isInteger(value) || value < 100 || value > 2147483647)
        return;
    if (typeof(Storage) !== "undefined")
        localStorage.setItem("mediawebapp-miniplayerdisplayperiod", value.toString());
    this.globalMiniPlayerDisplayPeriod = value;
};
public static  SetGlobalLanguage(value:string){
    const language = this.supportedLanguages.indexOf(value) >= 0 ? value : "en";
    if (typeof(Storage) !== "undefined") 
        localStorage.setItem("mediawebapp-language",language);
    this.globalLanguage = language;
};
public static  SetGlobalColor(value:string){
    if (typeof(Storage) !== "undefined") 
        localStorage.setItem("mediawebapp-color",value);
    this.globalColor = value;
};
public static  SetGlobalAccount(value:string){
    if (typeof(Storage) !== "undefined") 
        localStorage.setItem("mediawebapp-account",value);
    this.globalAccount = value;
};
public static  SetGlobalSAS(value:string){
    if (typeof(Storage) !== "undefined") 
        localStorage.setItem("mediawebapp-sas",value);
    this.globalSAS = value;

};
public static  SetGlobalContainer(value:string){
    if (typeof(Storage) !== "undefined") 
        localStorage.setItem("mediawebapp-container",value);
    this.globalContainer = value;

};
public static  SetGlobalFolder(value:string){
    if (typeof(Storage) !== "undefined") 
        localStorage.setItem("mediawebapp-folder",value);
    this.globalFolder = value;

};
public static  SetGlobalMenuType(value:string){
    if (typeof(Storage) !== "undefined") 
        localStorage.setItem("mediawebapp-menutype",value);
    this.globalMenuType = value;

};
public static  SetCancellationToken(value:boolean) { 
    this.globalCancellationToken = value;
};


}

