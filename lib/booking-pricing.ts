import { excursionTransferAreas, excursionTransferQuote, marinaTransferAreas, normalizeTransferTrip, offersExcursionTransfer, SEDAN_PASSENGERS, tourTransferNote, transferTripLabel, type ExcursionTransferTrip } from "@/lib/tour-transfer";
import { optionalExtraPrice } from "@/lib/tour-extras";
import { tours, type Tour } from "@/data/tours";
import { calculateSenzoQuote, calculateTransferQuote } from "@/lib/transfer-quote";
import type { ParsedTransferRequest } from "@/lib/transfer-request";
import { pricingLine, type BookingPricingSnapshot, type PricingLine } from "@/lib/booking-pricing-snapshot";
import { groupRate } from "@/lib/group-pricing";
import { EXTRAS_CONFIG, SENZO_MALL_FARE, type ChildSeatType } from "@/lib/transfer-config";
import { datePriceRates, supportsDatePrice, type DatePriceLookup } from "@/lib/date-pricing";

type PricingInput = {
  type: "tour" | "transfer";
  tourName: string;
  tourSlug?: string;
  /** Service date and start time, used to find a price set for that date. */
  date?: string;
  time?: string;
  extras?: string[];
  selectedBoatOption?: string;
  selectedPackageOption?: string;
  extraQuantities?: Record<string, number>;
  transferRequired?: boolean;
  transferArea?: string;
  transferTrip?: ExcursionTransferTrip;
  /** Present for the per-vehicle airport transfer product; absent for legacy `service` transfers. */
  transfer?: ParsedTransferRequest;
  adults: number;
  youth: number;
  infants: number;
  service: string;
  pickup: string;
  dropoff: string;
  passengers: number;
  travelBags: number;
  cartItems?: {
    tourSlug: string;
    date: string;
    time: string;
    extras: string[];
    adults: number;
    youth: number;
    infants: number;
    selectedBoatOption?: string;
    selectedPackageOption?: string;
    extraQuantities?: Record<string, number>;
    transferRequired?: boolean;
    transferArea?: string;
    transferTrip?: ExcursionTransferTrip;
  }[];
};

const transferAreas = new Set(["Hurghada Airport", "Hurghada Hotels", "Senzo Mall", "Makadi Bay", "Sahl Hasheesh", "El Gouna", "Soma Bay"]);
const resortZones = new Set(["Makadi Bay", "Sahl Hasheesh", "El Gouna", "Soma Bay"]);

function wholeNumber(value: number, minimum: number, maximum: number) {
  return Number.isInteger(value) && value >= minimum && value <= maximum;
}

function calculateTourItem(input: Pick<PricingInput, "tourName" | "tourSlug" | "date" | "time" | "extras" | "adults" | "youth" | "infants" | "selectedBoatOption" | "selectedPackageOption" | "extraQuantities" | "transferRequired" | "transferArea" | "transferTrip">, catalog: Tour[], datePrices?: DatePriceLookup) {
  const tour = catalog.find((item) => item.slug === input.tourSlug) || catalog.find((item) => item.title === input.tourName);
  if (!tour) return { error: "Choose a valid tour." as const };
  if (tour.listingStatus === "paused" || tour.listingStatus === "unlisted") return { error: "This tour is not accepting bookings yet." as const };
  if (!wholeNumber(input.adults, 1, 30) || !wholeNumber(input.youth, 0, 30) || !wholeNumber(input.infants, 0, 10)) {
    return { error: "Choose a valid number of travelers." as const };
  }

  if (tour.groupSize && (input.adults + input.youth < tour.groupSize.min || input.adults + input.youth > tour.groupSize.max)) {
    return { error: `Choose ${tour.groupSize.min}–${tour.groupSize.max} travelers for this group rate. Contact us for other group sizes.` };
  }
  const normalPricing = tour.participantPricing || { adults: Number(tour.price) };
  // A price the admin set for this date replaces the adult rate (child rate keeps its proportion).
  const datePrice = input.date && supportsDatePrice(tour) ? datePrices?.(tour.slug, input.date, input.time) : undefined;
  const dateRates = datePriceRates(normalPricing.adults, normalPricing.youth, datePrice);
  const pricing = { ...normalPricing, adults: dateRates.adult, youth: dateRates.youth };
  if (input.youth && pricing.youth === undefined && !tour.entrancePricing) return { error: "Youth pricing is not available for this tour." as const };
  if (input.infants && pricing.infants === undefined) return { error: "Infant pricing is not available for this tour." as const };
  const allowedExtras: Record<string, Record<string, { price: number; charge: "booking" | "adult" }>> = {
    "full-day-diving": { "diving-equipment": { price: 30, charge: "booking" } },
    "luxor-private-day-trip": { "tutankhamun-ticket": { price: optionalExtraPrice(30, tour.currency), charge: "booking" } },
  };
  const selectedExtras = [...new Set(input.extras || [])];
  const extraPrices = allowedExtras[tour.slug] || {};
  if (selectedExtras.some((extra) => extraPrices[extra] === undefined)) return { error: "Choose valid optional extras." as const };
  const extrasTotal = selectedExtras.reduce((sum, extra) => {
    const option = extraPrices[extra];
    return sum + option.price * (option.charge === "adult" ? input.adults : 1);
  }, 0);
  const boat = tour.boatOptions?.find((option) => option.id === input.selectedBoatOption);
  if (tour.boatOptions?.length && !boat) return { error: "Choose a valid private boat." as const };
  const guests = input.adults + input.youth + input.infants;
  if (boat && guests > boat.capacity) return { error: `The selected boat accepts up to ${boat.capacity} passengers.` as const };
  const quantities = input.extraQuantities || {};
  if (Object.values(quantities).some((quantity) => !wholeNumber(quantity, 0, 30))) return { error: "Choose valid add-on quantities." as const };
  const allowedQuantityExtras = new Map((tour.bookingExtras || []).map((option) => [option.id, option]));
  if (Object.keys(quantities).some((id) => !allowedQuantityExtras.has(id))) return { error: "Choose valid quantity add-ons." as const };
  const quantityExtrasTotal = Object.entries(quantities).reduce((sum, [id, quantity]) => sum + (allowedQuantityExtras.get(id)?.price || 0) * quantity, 0);
  if (input.transferRequired) {
    const areas: readonly string[] = tour.requiresMarinaTransferChoice ? marinaTransferAreas : excursionTransferAreas;
    if (!offersExcursionTransfer(tour) || !areas.includes(input.transferArea || "")) {
      return { error: tour.requiresMarinaTransferChoice ? "Choose a valid marina transfer area." : "Choose a valid trip transfer area." };
    }
  }
  const packages = tour.additionalPackages?.length ? [
    { id: "primary", price: Number(tour.packagePrice ?? tour.price), youthPrice: pricing.youth, label: tour.packageName ?? tour.title },
    ...tour.additionalPackages.map((pkg, index) => ({ id: `package-${index}`, price: Number(pkg.price), youthPrice: pkg.youthPrice, label: pkg.name })),
  ].sort((a, b) => a.price - b.price) : [];
  const selectedPackage = input.selectedPackageOption
    ? packages.find(pkg => pkg.id === input.selectedPackageOption)
    : packages[0];
  if (input.selectedPackageOption && !selectedPackage) return { error: "Choose a valid package." };
  const adultRate = selectedPackage?.price ?? groupRate(tour.groupPricing, input.adults + input.youth) ?? pricing.adults;
  const youthRate = selectedPackage?.youthPrice ?? pricing.youth ?? adultRate;
  const entranceTotal = tour.entrancePricing ? input.adults * tour.entrancePricing.adults + input.youth * tour.entrancePricing.youth : 0;
  const participantTotal = boat
    ? boat.price + entranceTotal
    : tour.pricingMode === "per-booking"
    ? pricing.adults
    : input.adults * adultRate + input.youth * youthRate + input.infants * (pricing.infants ?? 0);
  const transferTrip = normalizeTransferTrip(input.transferTrip);
  const transferQuote = input.transferRequired ? excursionTransferQuote(input.transferArea, guests, tour.currency || "USD", transferTrip) : null;
  const amount = Math.round((participantTotal + extrasTotal + quantityExtrasTotal + (transferQuote?.amount || 0)) * 100) / 100;
  const guestSummary = tour.pricingMode === "per-booking"
    ? `${guests} passenger${guests === 1 ? "" : "s"}${boat ? ` · ${boat.label}` : ""}`
    : `${input.adults} adult${input.adults === 1 ? "" : "s"}${pricing.youth !== undefined ? ` · ${input.youth} youth` : ""}${pricing.infants !== undefined ? ` · ${input.infants} infant${input.infants === 1 ? "" : "s"}` : ""}`;
  const lines: PricingLine[] = [];
  if (boat || tour.pricingMode === "per-booking") {
    lines.push(pricingLine("booking", 1, boat ? boat.price : pricing.adults, boat?.label));
    if (boat && tour.entrancePricing) {
      if (input.adults) lines.push(pricingLine("entrance", input.adults, tour.entrancePricing.adults, "Adults"));
      if (input.youth) lines.push(pricingLine("entrance", input.youth, tour.entrancePricing.youth, "Children / youth"));
    }
  } else {
    if (input.adults) lines.push(pricingLine("adults", input.adults, adultRate, selectedPackage?.label));
    if (input.youth) lines.push(pricingLine("youth", input.youth, youthRate, selectedPackage?.label));
    if (input.infants) lines.push(pricingLine("infants", input.infants, pricing.infants ?? 0));
  }
  for (const id of selectedExtras) {
    const option = extraPrices[id];
    lines.push(pricingLine("extra", option.charge === "adult" ? input.adults : 1, option.price, id.replaceAll("-", " ")));
  }
  for (const [id, quantity] of Object.entries(quantities)) {
    const extra = allowedQuantityExtras.get(id)!;
    if (quantity) lines.push(pricingLine("extra", quantity, extra.price, extra.label));
  }
  if (transferQuote) lines.push(pricingLine("vehicle", transferQuote.cars, transferQuote.unitPrice, `${input.transferArea} ${transferTrip === "one_way" ? "→" : "↔"} Hurghada · ${transferTripLabel(transferTrip).toLowerCase()} sedan (up to ${SEDAN_PASSENGERS} passengers per car)`));
  const pricingSnapshot: BookingPricingSnapshot = {
    version: 1, currency: tour.currency || "USD", subtotal: amount, pending: false,
    trips: [{ slug: tour.slug, name: tour.title, guests, participants: { adults: input.adults, youth: input.youth, infants: input.infants }, lines }],
  };
  return { data: { amount, guests, guestSummary, tourName: tour.title, currency: tour.currency || "USD", pricingSnapshot, transferNote: tourTransferNote({ ...input, transferTrip }, guests, tour.currency || "USD") } };
}

function calculateBookingPriceInternal(input: PricingInput, catalog: Tour[], datePrices?: DatePriceLookup) {
  if (input.type === "tour") {
    if (input.tourSlug === "multi-trip") {
      if (!input.cartItems || input.cartItems.length < 1) return { error: "Add at least one valid trip." as const };
      const pricedItems = [];
      for (const item of input.cartItems) {
        const result = calculateTourItem({ ...item, tourName: "" }, catalog, datePrices);
        if (!result.data) return { error: result.error };
        pricedItems.push({ ...result.data, date: item.date, time: item.time });
      }
      const amount = pricedItems.reduce((sum, item) => sum + item.amount, 0);
      const currencies = [...new Set(pricedItems.map((item) => item.currency))];
      if (currencies.length !== 1) return { error: "Trips with different base currencies must be booked separately." as const };
      const guests = pricedItems.reduce((sum, item) => sum + item.guests, 0);
      return { data: {
        amount,
        guests,
        guestSummary: `${input.cartItems.length} trips · ${guests} participant places`,
        tourName: `Multi-trip booking: ${pricedItems.map((item) => item.tourName).join(" + ")}`,
        price: `${currencies[0] === "EUR" ? "€" : "$"}${amount.toFixed(2)} combined total`, currency: currencies[0],
        items: pricedItems,
        pricingSnapshot: {
          version: 1, currency: currencies[0], subtotal: amount, pending: false,
          trips: pricedItems.flatMap(item => item.pricingSnapshot.trips.map(trip => ({ ...trip, date: item.date, time: item.time }))),
        } satisfies BookingPricingSnapshot,
      } };
    }
    const result = calculateTourItem(input, catalog, datePrices);
    if (!result.data) return result;
    return { data: { ...result.data, price: `${result.data.currency === "EUR" ? "€" : "$"}${result.data.amount.toFixed(2)} total` } };
  }

  if (input.transfer) {
    return priceAirportTransfer(input.transfer);
  }

  if (!wholeNumber(input.passengers, 1, 30) || !wholeNumber(input.travelBags, 0, 60)) {
    return { error: "Enter valid passenger and bag counts." as const };
  }
  if (!transferAreas.has(input.pickup) || !transferAreas.has(input.dropoff) || input.pickup === input.dropoff) {
    return { error: "Choose a valid transfer route." as const };
  }

  const isAirport = input.service === "airport";
  const isSenzo = input.service === "senzo";
  if (!isAirport && !isSenzo) return { error: "Choose a valid transfer service." as const };
  if (isAirport && input.pickup !== "Hurghada Airport" && input.dropoff !== "Hurghada Airport") {
    return { error: "Airport transfers must start or finish at Hurghada Airport." as const };
  }

  const resortZone = resortZones.has(input.pickup) || resortZones.has(input.dropoff);

  if (isSenzo) {
    if (input.pickup !== "Senzo Mall" && input.dropoff !== "Senzo Mall") {
      return { error: "Senzo transfers must start or finish at Senzo Mall." as const };
    }
    const quote = calculateSenzoQuote({ passengers: input.passengers, travelBags: input.travelBags, resortZone });
    if (!quote.ok) {
      if (quote.reason === "bags_not_allowed") return { error: "Travel bags are not carried on the Senzo Mall transfer." as const };
      if (quote.reason === "group_exceeds_fleet") return { error: "Message us on WhatsApp to arrange a Senzo transfer for a group this size." as const };
      return { error: "Enter a valid number of passengers." as const };
    }
    const vehicleSummary = quote.allocatedVehicles
      .map((entry) => `${entry.count}× ${VEHICLE_NAMES[entry.vehicleClass] ?? entry.vehicleClass}`)
      .join(" + ");
    return {
      data: {
        amount: quote.total,
        guests: input.passengers,
        guestSummary: `${input.passengers} passenger${input.passengers === 1 ? "" : "s"} · ${vehicleSummary}`,
        tourName: "Senzo Mall one-way transfer",
        price: `$${quote.total.toFixed(2)} total — private vehicle${quote.vehicleCount === 1 ? "" : "s"}, not per person`,
        currency: "USD" as const,
      },
    };
  }

  if (isAirport && input.travelBags > (input.passengers <= 2 ? 2 : input.passengers * 2)) {
    return { error: "The selected vehicle cannot carry that many travel bags." as const };
  }

  const amount = 20 + (resortZone ? 7 : 0);
  return { data: { amount, guests: input.passengers, guestSummary: `${input.passengers} passenger${input.passengers === 1 ? "" : "s"}`, tourName: "Hurghada Airport one-way transfer", price: `$${amount.toFixed(2)} fixed one-way fare`, currency: "USD" } };
}

/**
 * `datePrices` supplies prices set for single dates in Availability & pricing. Checkout passes
 * it so those dates are charged at their own price; without it every date uses the normal price.
 */
export function calculateBookingPrice(input: PricingInput, catalog: Tour[] = tours, datePrices?: DatePriceLookup) {
  const result = calculateBookingPriceInternal(input, catalog, datePrices);
  if (!result.data) return result;
  if ("pricingSnapshot" in result.data && result.data.pricingSnapshot) return { data: { ...result.data, pricingSnapshot: result.data.pricingSnapshot }, error: undefined };
  const data = result.data;
  const request = input.transfer;
  const quote = request ? calculateTransferQuote(request.quoteInput) : null;
  const pending = quote?.requiresManualConfirmation ?? false;
  const lines: PricingLine[] = [];
  if (quote && !pending) {
    const legs = request?.tripType === "round_trip" ? 2 : 1;
    for (const vehicle of quote.legVehicles) lines.push(pricingLine("vehicle", legs, vehicle.legFare, VEHICLE_NAMES[vehicle.vehicleClass]));
    for (const [seat, count] of Object.entries(request!.childSeats)) {
      if (count) lines.push(pricingLine("extra", count * legs, EXTRAS_CONFIG.childSeatPrice[seat as ChildSeatType], `${seat} seat / leg`));
    }
  } else if (!pending && input.service === "senzo") {
    const senzo = calculateSenzoQuote({ passengers: input.passengers, travelBags: input.travelBags, resortZone: resortZones.has(input.pickup) || resortZones.has(input.dropoff) });
    for (const vehicle of senzo.allocatedVehicles) lines.push(pricingLine("vehicle", vehicle.count, SENZO_MALL_FARE[vehicle.vehicleClass]!, VEHICLE_NAMES[vehicle.vehicleClass]));
    if (senzo.resortSupplement) lines.push(pricingLine("extra", 1, senzo.resortSupplement, "Resort transfer supplement"));
  } else if (!pending) {
    // Legacy fares are fixed per booking, not per passenger.
    lines.push(pricingLine("booking", 1, data.amount));
  }
  const pricingSnapshot: BookingPricingSnapshot = {
    version: 1, currency: data.currency, subtotal: data.amount, pending,
    trips: [{ name: data.tourName, guests: data.guests,
      participants: request ? { adults: request.adults, youth: request.children, infants: request.infants } : null, lines }],
  };
  return { data: { ...data, pricingSnapshot }, error: undefined };
}

const ZONE_NAMES: Record<string, string> = {
  hurghada_city: "Hurghada City",
  el_ahyaa: "El Ahyaa / North Hurghada",
  sahl_hasheesh: "Sahl Hasheesh",
  makadi_bay: "Makadi Bay",
  el_gouna: "El Gouna",
  soma_bay: "Soma Bay",
  safaga: "Safaga",
  el_quseir: "El Quseir",
  port_ghalib: "Port Ghalib",
  marsa_alam: "Marsa Alam",
};

const VEHICLE_NAMES: Record<string, string> = {
  sedan: "Private Sedan",
  suv: "Private SUV",
  minivan: "Private Minivan",
  hiace: "Private Hiace / Van",
  minibus: "Private Minibus",
};

function transferJourneyName(request: ParsedTransferRequest) {
  const zoneName = request.zone ? ZONE_NAMES[request.zone] : "your accommodation";
  const airportSide = request.airport === "RMF" ? "Marsa Alam Airport" : "Hurghada Airport";
  const label = request.pickupPlaceText && request.dropoffPlaceText
    ? `${request.pickupPlaceText} → ${request.dropoffPlaceText}`
    : request.direction === "hotel_to_airport"
    ? `${zoneName} → ${airportSide}`
    : request.direction === "hotel_to_hotel"
    ? `${request.pickupPlaceText || "Hotel"} → ${request.dropoffPlaceText || "Hotel"}`
    : `${airportSide} → ${zoneName}`;
  return `Private transfer: ${label}${request.tripType === "round_trip" ? " (round trip)" : ""}`;
}

/**
 * Authoritative fare for the per-vehicle airport transfer product. The browser
 * shows a live quote from the same `calculateTransferQuote`; this recomputes it
 * from the parsed inputs so a tampered payload cannot change the total.
 */
export function priceAirportTransfer(request: ParsedTransferRequest) {
  const quote = calculateTransferQuote(request.quoteInput);
  const tourName = transferJourneyName(request);
  const passengerBits = [
    `${request.adults} adult${request.adults === 1 ? "" : "s"}`,
    request.children ? `${request.children} child${request.children === 1 ? "" : "ren"}` : "",
    request.infants ? `${request.infants} infant${request.infants === 1 ? "" : "s"}` : "",
  ].filter(Boolean).join(" · ");

  if (quote.requiresManualConfirmation) {
    return {
      data: {
        amount: 0,
        guests: quote.totalPassengers,
        guestSummary: `${passengerBits} · quote on request`,
        tourName,
        price: "Quote requested — our team will confirm the vehicle and fare",
        currency: "USD" as const,
      },
    };
  }

  const vehicleSummary = quote.allocatedVehicles
    .map((entry) => `${entry.count}× ${VEHICLE_NAMES[entry.vehicleClass] ?? entry.vehicleClass}`)
    .join(" + ");

  return {
    data: {
      amount: quote.total,
      guests: quote.totalPassengers,
      guestSummary: `${passengerBits} · ${vehicleSummary}`,
      tourName,
      price: `$${quote.total.toFixed(2)} total — private vehicle${quote.vehicleCount === 1 ? "" : "s"}, not per person`,
      currency: "USD" as const,
    },
  };
}
