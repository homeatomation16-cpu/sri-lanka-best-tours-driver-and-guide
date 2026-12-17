"use client";

import { useEffect } from "react";
import { trackTourView } from "@/lib/analytics";

/** Sends one GA4 view_tour event when a tour or excursion detail page is shown. Renders nothing. */
export default function TrackTourView({ tourId, tourType }: { tourId: string; tourType: "tour" | "excursion" }) {
  useEffect(() => {
    trackTourView({ tourId, tourType });
  }, [tourId, tourType]);
  return null;
}
