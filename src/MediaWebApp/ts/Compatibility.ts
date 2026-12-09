import "core-js/stable";

if(!("isConnected" in Node.prototype))
{
    Object.defineProperty(Node.prototype, "isConnected", {
        get(this: Node): boolean {
            const root = this.ownerDocument || document;
            return this === root || root.documentElement.contains(this);
        }
    });
}

if(!Element.prototype.matches)
{
    Object.defineProperty(Element.prototype, "matches", {
        configurable: true,
        writable: true,
        value: Element.prototype.webkitMatchesSelector
    });
}

if(!Element.prototype.closest)
{
    Element.prototype.closest = function(selector: string): Element | null {
        let element: Element | null = this;
        while(element)
        {
            if(element.matches(selector))
                return element;
            element = element.parentElement;
        }
        return null;
    };
}

if(!window.CSS || !CSS.supports("display", "grid"))
    document.documentElement.classList.add("media-legacy");

// iOS before 11 lacks safe-area insets, so reserve the translucent status bar manually in home-screen mode.
if((navigator as Navigator & { standalone?: boolean }).standalone &&
    !(window.CSS && (CSS.supports("padding-top: env(safe-area-inset-top)") || CSS.supports("padding-top: constant(safe-area-inset-top)"))))
    document.documentElement.classList.add("media-standalone-statusbar");
