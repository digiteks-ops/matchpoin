import { NextResponse } from "next/server";
import { logError } from "@/lib/errors";

export const dynamic = "force-dynamic";

interface LocationSuggestion {
  name: string;
  address: string;
  province: string | null;
  city: string | null;
  source: "google" | "osm";
}

const GOOGLE_MAPS_API_KEY = process.env.GOOGLE_MAPS_API_KEY?.trim();

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function optional(value: unknown): string | null {
  const cleaned = text(value);
  return cleaned ? cleaned : null;
}

async function searchGoogleMaps(
  query: string,
  province: string,
  city: string
): Promise<LocationSuggestion[]> {
  if (!GOOGLE_MAPS_API_KEY) return [];

  const input = [query, city, province, "Indonesia"].filter(Boolean).join(", ");
  const url = new URL("https://maps.googleapis.com/maps/api/place/autocomplete/json");
  url.searchParams.set("input", input);
  url.searchParams.set("language", "id");
  url.searchParams.set("components", "country:id");
  url.searchParams.set("key", GOOGLE_MAPS_API_KEY);

  const response = await fetch(url, {
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) return [];

  const json = (await response.json()) as {
    status?: string;
    predictions?: Array<{
      description?: string;
      structured_formatting?: {
        main_text?: string;
        secondary_text?: string;
      };
      terms?: Array<{ value?: string }>;
    }>;
  };
  if (json.status !== "OK") return [];

  return (json.predictions ?? []).flatMap((prediction) => {
    const name =
      text(prediction.structured_formatting?.main_text) ||
      text(prediction.terms?.[0]?.value) ||
      text(prediction.description);
    if (!name) return [];
    return [
      {
        name,
        address: text(prediction.description) || name,
        province: null,
        city: null,
        source: "google" as const,
      },
    ];
  });
}

async function searchOpenStreetMap(
  query: string,
  province: string,
  city: string
): Promise<LocationSuggestion[]> {
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("q", [query, city, province, "Indonesia"].filter(Boolean).join(", "));
  url.searchParams.set("limit", "6");
  url.searchParams.set("addressdetails", "1");
  url.searchParams.set("countrycodes", "id");
  url.searchParams.set("accept-language", "id");

  const contact = process.env.NEXT_PUBLIC_CONTACT_EMAIL?.trim() || "matchpoin.id@gmail.com";
  const response = await fetch(url, {
    headers: {
      // Kebijakan Nominatim: sertakan identitas aplikasi dan kontak publik.
      "User-Agent": `MATCHPOIN/1.0 (${contact})`,
      Accept: "application/json",
    },
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) return [];

  const json = (await response.json()) as Array<{
    name?: string;
    display_name?: string;
    address?: Record<string, string>;
  }>;

  return json.flatMap((item) => {
    const address = item.address ?? {};
    const name =
      text(item.name) ||
      text(item.display_name?.split(",")[0]) ||
      "";
    if (!name) return [];
    return [
      {
        name,
        address: text(item.display_name) || name,
        province: optional(address.state ?? address.region),
        city: optional(
          address.city ?? address.town ?? address.county ?? address.municipality
        ),
        source: "osm" as const,
      },
    ];
  });
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const query = text(searchParams.get("q")).slice(0, 120);
  const province = text(searchParams.get("province")).slice(0, 80);
  const city = text(searchParams.get("city")).slice(0, 80);

  if (query.length < 3) {
    return NextResponse.json({ suggestions: [] });
  }

  // Google Maps dipakai bila GOOGLE_MAPS_API_KEY tersedia. Tanpa key,
  // OpenStreetMap menjadi fallback gratis; bila keduanya kosong, UI tetap
  // mengizinkan input manual.
  let google: LocationSuggestion[] = [];
  if (GOOGLE_MAPS_API_KEY) {
    try {
      google = await searchGoogleMaps(query, province, city);
    } catch (error) {
      // Kegagalan Google tidak boleh mematikan fallback OSM.
      logError("locations.google", error, { query });
    }
  }
  if (google.length > 0) {
    return NextResponse.json({ suggestions: google });
  }

  try {
    const osm = await searchOpenStreetMap(query, province, city);
    return NextResponse.json({ suggestions: osm });
  } catch (error) {
    logError("locations.search", error, { query });
    return NextResponse.json({ suggestions: [] });
  }
}
