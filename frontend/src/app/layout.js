import "./globals.css";
import AuthGuard from "./components/AuthGuard";

export const metadata = {

    title: "PrzemAI",

    description: "Executive AI Assistant",
    appleWebApp: { capable: true, title: "PrzemAI", statusBarStyle: "default" },
    icons: { apple: [{ url: "/app-icon-180.png", sizes: "180x180" }] }

};

export const viewport = { themeColor: "#0a162d" };

export default function RootLayout({ children }) {

    return (

        <html lang="pl">

            <body>

                <AuthGuard>

                    {children}

                </AuthGuard>

            </body>

        </html>

    );

}