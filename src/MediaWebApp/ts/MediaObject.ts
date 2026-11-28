import { GetFileAsync,isNullOrUndefined,isNullOrUndefinedOrEmpty } from "./Common";
import { IMediaObject } from "./IMediaObject";

/**
 * MediaObject
 */
 export class MediaObject implements IMediaObject {
    private _type: string;
    private _title: string;
    private _description: string;
    private _mainContentUrl: string;
    private _mainContentImageUrl: string;
    private _previewContentUrl: string;
    private _previewContentImageUrl: string;
    private _path: string;
    private _index: number; 
    private _mediaParent: IMediaObject|null;
    private _mediaChildList:  Array<IMediaObject>;
    private _catalogUrl?: string;
    private _catalogChildCount?: number;
    private _catalogTrackCount?: number;

    constructor(name: string = "",description: string = "", contentUrl: string = "", imageUrl: string = "", previewContentUrl: string = "", previewImageUrl: string = ""){
        this._type = this.getType();
        this._title = name;
        this._mediaChildList = new Array<IMediaObject>();
        this._path = "/" + this._title;
        this._description = description;
        this._mainContentUrl = contentUrl;
        this._mainContentImageUrl = imageUrl;
        this._previewContentUrl = previewContentUrl;
        this._previewContentImageUrl = previewImageUrl;
        this._mediaParent = null;
        this._index = 0;
    }

    private getType(): string {
        let comp:any = this.constructor;
        return comp.name;
    }
    public GetType(): string {
        return this._type;
    }
    public GetName(): string {
        return this._title;
    }
    public GetDescription(): string {
        return this._description;
    }
    public GetAlbum(): string {
        return MediaObject.GetValue(this._description,"Album")
    }
    public GetArtist(): string {
        return MediaObject.GetValue(this._description,"Artist")
    }
    public GetTrack(): string {
        return MediaObject.GetValue(this._description,"Track")
    }
    public GetTitle(): string {
        return MediaObject.GetValue(this._description,"Title")
    }
    public GetFileDate(): string {
        return MediaObject.GetValue(this._description,"Date")
    }
    public GetFolder(): string {
        return MediaObject.GetValue(this._description,"Folder")
    }
    public GetFileSize(): string {
        return MediaObject.GetValue(this._description,"Size")
    }
    public static GetValue(source: string, field: string):string
    {
        let result:string = "";
        let pos:number = 0;

        if(!isNullOrUndefinedOrEmpty(source)){
            while (pos>=0){
                pos = source.indexOf("{{",pos);
                if(pos>=0){
                    let endtagpos:number = source.indexOf(":",pos+2);
                    if(endtagpos>0){
                        let tag:string = source.substr(pos+2,endtagpos-pos-2);
                        if(tag.trim().toLowerCase() == field.toLowerCase())
                        {
                            pos = source.indexOf("}}",endtagpos+1);
                            if(pos>0)
                                result = source.substr(endtagpos+1,pos-endtagpos-1).trim();
                            break;
                        }
                    }
                    pos += 2;
                }
            }
        }
        return result;
    }

    public GetContentUrl(): string {
        return this._mainContentUrl;
    }
    public GetImageUrl(): string {
        return this._mainContentImageUrl;
    }
    public GetPreviewContentUrl(): string {
        return this._previewContentUrl;
    }
    public GetPreviewImageUrl(): string {
        return this._previewContentImageUrl;
    }

    public GetIndex(): number {
        return this._index;
    }
    public SetIndex(index: number): void {
        this._index = index;
    }

    public GetSubfolderPath(title: string): string {
        return title.replace("/","_");
    }
    public SetAbsolutePath(parentPath: string): void {
        this._path = parentPath + "/" + this.GetSubfolderPath(this._title);
        if(this.HasChild()){
            for(var i:number = 0; i < this.GetChildrenLength();i++){
                let mo = this.GetChildWithIndex(i);
                if(mo)
                    mo.SetAbsolutePath(this._path);
            }
        }
    }
    public GetChildWithName(name: string): IMediaObject | null {
        if((this._mediaChildList != null)&&( this._mediaChildList.length>0))
        {
            for (var i:number = 0; i<this._mediaChildList.length ;i++)
            {
                var m = this._mediaChildList[i];
                if(m.GetName() === name)
                    return m;
            }
        }
        return null;                
    }
    public GetPath(): string
    {
        return this._path;
    }
    public GetParent(): IMediaObject | null
    {
        return this._mediaParent;
    }
    public GetRoot(): IMediaObject | null
    {
        var parent:IMediaObject|null;
        for(parent = this; (parent!=null) && (!isNullOrUndefined(parent.GetParent())); parent = parent.GetParent());
        return parent;
    }
    public SetParent(parent: IMediaObject)
    {
        this._mediaParent = parent;
    }
    public AddChild(child: IMediaObject)
    {
        this._mediaChildList.push(child);
        child.SetAbsolutePath(this._path);  
        child.SetIndex(this._mediaChildList.length-1);
    }
    public RemoveChild(child: IMediaObject)
    {
        for(var i:number = 0; i < this._mediaChildList.length; i++){
            if(this._mediaChildList[i] == child){
                this._mediaChildList.splice(i,1);
                break;
            }
        }
    }
    public RemoveChildWithIndex(index: number)
    {
        return this._mediaChildList.splice(index,1);        
    }
    public RemoveChildWithName(name: string)
    {
        for(var i:number = 0; i < this._mediaChildList.length; i++){
            if(this._mediaChildList[i].GetName() == name){
                this._mediaChildList.splice(i,1);
                break;
            }
        }
    }

    public GetChildren():Array<IMediaObject>
    {
        return this._mediaChildList;        
    }
    public GetChildrenLength(): number
    {
        return this._catalogChildCount ?? this._mediaChildList.length;
    }
    public HasChild(): boolean
    {
        if(this.GetChildrenLength() > 0)
            return true;
        return false;        
    }
    public GetChildWithIndex(index: number): IMediaObject|null
    {
        if((this._mediaChildList != null)&&( index < this._mediaChildList.length))
            return this._mediaChildList[index];
        return null;        
    }
    public SetChildren(arr: Array<IMediaObject>)
    {
        this._mediaChildList = arr;
        for(let index = 0; index < this._mediaChildList.length; index++) {
            const child = this._mediaChildList[index];
            child.SetParent(this);
            child.SetIndex(index);
            child.SetAbsolutePath(this._path);
        }
    }
    public HasUnloadedCatalogChildren(): boolean
    {
        return !!this._catalogUrl && this._mediaChildList.length === 0 && this.GetChildrenLength() > 0;
    }
    public GetCatalogTrackCount(): number
    {
        return this._catalogTrackCount ?? 0;
    }
    public async LoadCatalogChildren(): Promise<void>
    {
        if(!this.HasUnloadedCatalogChildren() || !this._catalogUrl)
            return;
        const source = await GetFileAsync(this._catalogUrl);
        if(!source)
            throw new Error("Unable to download the music catalog section.");
        const loaded = MediaObject.Deserialize(source);
        if(loaded.GetPath() !== this.GetPath() || loaded.GetChildren().length !== this.GetChildrenLength())
            throw new Error("The music catalog section does not match the selected folder.");
        this._mediaChildList = loaded.GetChildren();
        MediaObject.CheckTree(this);
    }
    public GetPrevious(): IMediaObject | null
    {
        if(this.GetParent()!=null)
        {
            if(this._index>0){
                var mo = this.GetParent();
                if(mo)
                    return mo.GetChildWithIndex(this._index-1);
            }
        }
        return null;
    }
    public GetNext(): IMediaObject | null
    {
        var mo = this.GetParent();
        if(mo!=null)
        {
            if(this._index+1<mo.GetChildrenLength()){
                
                return mo.GetChildWithIndex(this._index+1);
            }
        }
        return null;
    }
    public GetPreviousPage(pagesize:number): IMediaObject | null
    {
        if(pagesize == 0)
            return null;
        if(this.GetParent()!=null)
        {
            if(this._index-pagesize>=0){
                var mo = this.GetParent();
                if(mo)
                    return mo.GetChildWithIndex(this._index-pagesize);
            }
        }
        return null;
    }
    public GetNextPage(pagesize:number): IMediaObject | null
    {
        if(pagesize == 0)
            return null;
        if(this.GetParent()!=null)
        {
            var mo = this.GetParent();
            if(mo)
                if(this._index+pagesize<mo.GetChildrenLength())
                    return mo.GetChildWithIndex(this._index+pagesize);
        }
        return null;
    }

    public static fromJSON(d: Object): MediaObject
    {
        var object: MediaObject = Object.assign(new MediaObject("","","","","",""), d);
        if(!isNullOrUndefined(object))
        {
            // Replace parsed children as they are hydrated instead of retaining a second complete tree.
            const children = object.GetChildren();
            for(var i: number = 0 ; i < children.length; i++)
            {
                var mo = children[i];
                if(mo)
                    children[i] = MediaObject.fromJSON(mo);
            }
        }
        return object;

    }
    public static CheckTree(cur: IMediaObject): void
    {
        if(!isNullOrUndefined(cur)){
            if(cur.HasChild())
            {
                for(let i = 0; i < cur.GetChildrenLength() ; i++)
                {
                    let child = cur.GetChildWithIndex(i);
                    if(child){
                        child.SetParent(cur);
                        child.SetIndex(i);
                        child.SetAbsolutePath(cur.GetPath());
                        this.CheckTree(child);
                    }
                }
            }
        }        
    }
    public static UnCheckTree(cur: IMediaObject): void
    {
        if(!isNullOrUndefined(cur)){
            if(cur.HasChild())
            {
                for(let i = 0; i < cur.GetChildrenLength() ; i++)
                {
                    let child = cur.GetChildWithIndex(i);
                    if(child){
                        child.SetParent(null);
                        this.UnCheckTree(child);
                    }
                }
            }
        }        
    }
    public static Deserialize(content: string): MediaObject
    {        
        var result:MediaObject = this.fromJSON(JSON.parse(content));
        if(!isNullOrUndefined(result))
        {
            MediaObject.CheckTree(result);
        }
        return result;
    }
    public static Serialize(input: IMediaObject): string | null
    {
        if(!isNullOrUndefined(input))
        {
            return JSON.stringify(input, (key, value) =>
                key === "_mediaParent" ? null : value);
        }
        return null;
    }
}
