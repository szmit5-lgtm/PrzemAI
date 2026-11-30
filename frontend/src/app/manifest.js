export default function manifest() {
    return {
        id: "/",
        name: "PrzemAI",
        short_name: "PrzemAI",
        lang: "pl",
        start_url: "/",
        scope: "/",
        display: "standalone",
        background_color: "#0a162d",
        theme_color: "#0a162d",
        icons: [192, 512].map(size => ({
            src: "/app-icon-" + size + ".png",
            sizes: size + "x" + size,
            type: "image/png"
        }))
    };
}
