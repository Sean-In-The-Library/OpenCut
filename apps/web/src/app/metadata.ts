import type { Metadata } from "next";
import { SITE_URL } from "@/site/brand";

const PRIVATE_APP_NAME = "Sean // OpenCut Director";
const PRIVATE_APP_DESCRIPTION =
	"A private, agent-assisted video editing workspace built on OpenCut.";
const PRIVATE_APP_PREVIEW_IMAGE = "/open-graph/default.jpg";

export const baseMetaData: Metadata = {
	metadataBase: new URL(SITE_URL),
	title: PRIVATE_APP_NAME,
	description: PRIVATE_APP_DESCRIPTION,
	applicationName: PRIVATE_APP_NAME,
	openGraph: {
		title: PRIVATE_APP_NAME,
		description: PRIVATE_APP_DESCRIPTION,
		siteName: PRIVATE_APP_NAME,
		locale: "en_US",
		type: "website",
		images: [
			{
				url: PRIVATE_APP_PREVIEW_IMAGE,
				width: 1200,
				height: 630,
				alt: PRIVATE_APP_NAME,
			},
		],
	},
	twitter: {
		card: "summary_large_image",
		title: PRIVATE_APP_NAME,
		description: PRIVATE_APP_DESCRIPTION,
		images: [PRIVATE_APP_PREVIEW_IMAGE],
	},
	pinterest: {
		richPin: false,
	},
	robots: {
		index: false,
		follow: false,
		nocache: true,
		googleBot: {
			index: false,
			follow: false,
			noimageindex: true,
		},
	},
	icons: {
		icon: [
			{ url: "/favicon.ico" },
			{ url: "/icons/favicon-16x16.png", sizes: "16x16", type: "image/png" },
			{ url: "/icons/favicon-32x32.png", sizes: "32x32", type: "image/png" },
			{ url: "/icons/favicon-96x96.png", sizes: "96x96", type: "image/png" },
		],
		apple: [
			{ url: "/icons/apple-icon-57x57.png", sizes: "57x57", type: "image/png" },
			{ url: "/icons/apple-icon-60x60.png", sizes: "60x60", type: "image/png" },
			{ url: "/icons/apple-icon-72x72.png", sizes: "72x72", type: "image/png" },
			{ url: "/icons/apple-icon-76x76.png", sizes: "76x76", type: "image/png" },
			{
				url: "/icons/apple-icon-114x114.png",
				sizes: "114x114",
				type: "image/png",
			},
			{
				url: "/icons/apple-icon-120x120.png",
				sizes: "120x120",
				type: "image/png",
			},
			{
				url: "/icons/apple-icon-144x144.png",
				sizes: "144x144",
				type: "image/png",
			},
			{
				url: "/icons/apple-icon-152x152.png",
				sizes: "152x152",
				type: "image/png",
			},
			{
				url: "/icons/apple-icon-180x180.png",
				sizes: "180x180",
				type: "image/png",
			},
		],
		shortcut: ["/favicon.ico"],
	},
	appleWebApp: {
		capable: true,
		title: PRIVATE_APP_NAME,
	},
	manifest: "/manifest.json",
	other: {
		"msapplication-config": "/browserconfig.xml",
	},
};
