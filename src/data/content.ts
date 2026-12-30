import type {
  DestinationItem,
  ExperienceItem,
  FaqEntry,
  PlanningStep,
  TrustPassPillar,
} from '@/src/types/travel';

export const HERO_IMAGE = {
  url: '/src/assets/images/hero_udaipur_palace_1798662458313.jpg',
  alt: 'Udaipur lake palace and carved sandstone arches illuminated at dusk across calm Lake Pichola water in Rajasthan',
};

export const DESTINATIONS: DestinationItem[] = [
  {
    id: 'jaipur-rajasthan',
    name: 'Jaipur & the Aravalli Courts',
    state: 'Rajasthan',
    category: 'heritage',
    categoryLabel: 'Royal Heritage',
    seasonWindow: 'Oct – Mar',
    suggestedDays: '3–4 Days',
    pace: 'Measured',
    summary:
      'Sandstone courtyards, astronomical observatories, and block-print ateliers explored before the midday sun.',
    editorialNote:
      'Away from peak-hour bus routes, Jaipur rewards early mornings inside carved jharokha corridors, quiet visits to working stone-carving families, and long evenings on lime-plastered terraces overlooking the hills.',
    highlights: [
      'Early-access architectural walk across old-city bazaars and stepwells',
      'Private introduction to Jaipur astronomical heritage at Jantar Mantar',
      'Studio visit with traditional hand-block textile artisans in Sanganer',
      'Unrushed regional Rajasthani dining in restored heritage havelis',
    ],
    practicalNote:
      'Dry winters bring crisp mornings (10–14°C) and mild afternoons; carry light layers and modest attire for temple courtyards.',
    imageUrl: '/src/assets/images/dest_jaipur_amber_1798662457873.jpg',
    imageAlt: 'Sunlit carved sandstone courtyard colonnade with geometric shadows in Jaipur, Rajasthan',
    coordinatesLabel: '26.9124° N · 75.7873° E',
  },
  {
    id: 'kerala-backwaters',
    name: 'Alleppey & Malabar Waterways',
    state: 'Kerala',
    category: 'waterways',
    categoryLabel: 'Water & Coast',
    seasonWindow: 'Sep – Mar',
    suggestedDays: '3–5 Days',
    pace: 'Unhurried',
    summary:
      'Palm-shaded lagoons, timber houseboats, and spice-garden homestays along India’s calm southern edge.',
    editorialNote:
      'Southern India moves to a different rhythm. Mornings open with mist lifting off mirror-still canals, wooden canoes passing quietly between emerald banks, and fragrant cardamom breakfasts cooked to order.',
    highlights: [
      'Overnight stay aboard a restored teak kettuvallam along quieter canals',
      'Guided botanical walk through family-run cardamom and pepper estates',
      'Fort Kochi heritage lane stroll covering maritime and synagogue history',
      'Traditional Ayurvedic consultation at an established coastal retreat',
    ],
    practicalNote:
      'Tropical humidity remains gentle between November and February; breathable cotton and natural insect repellent make evenings effortless.',
    imageUrl: '/src/assets/images/dest_kerala_backwaters_1798662458086.jpg',
    imageAlt: 'Traditional teak houseboat gliding softly across calm palm-lined Kerala backwaters at sunrise',
    coordinatesLabel: '9.4981° N · 76.3388° E',
  },
  {
    id: 'varanasi-ghats',
    name: 'Varanasi Riverfront Dawn',
    state: 'Uttar Pradesh',
    category: 'cultural',
    categoryLabel: 'Sacred & Cultural',
    seasonWindow: 'Nov – Feb',
    suggestedDays: '2–3 Days',
    pace: 'Reflective',
    summary:
      'Ancient sandstone steps, silk weaving lanes, and river mornings experienced with sensitivity and quiet guidance.',
    editorialNote:
      'Visiting one of the world’s oldest continuously inhabited cities calls for preparation and respect. A knowledgeable local host turns sensory intensity into deep understanding—especially in the hush before sunrise.',
    highlights: [
      'Private wooden rowboat along the southern ghats as morning lamps are lit',
      'Guided cultural orientation covering temple etiquette and photography norms',
      'Visit to a heritage Banarasi handloom workshop in the old quarter',
      'Late afternoon excursion to the Buddhist ruins and museum at Sarnath',
    ],
    practicalNote:
      'Footwear is removed at sacred sites; carry thick socks for cool stone steps and refrain from photographing cremation ceremonies.',
    imageUrl: '/src/assets/images/dest_varanasi_ghats_1798662457352.jpg',
    imageAlt: 'Ancient sandstone riverfront steps in Varanasi glowing softly with oil lamps at misty sunrise',
    coordinatesLabel: '25.3176° N · 82.9739° E',
  },
  {
    id: 'ladakh-himalayas',
    name: 'Ladakh High Valleys',
    state: 'Ladakh',
    category: 'himalayas',
    categoryLabel: 'Himalayan',
    seasonWindow: 'May – Sep',
    suggestedDays: '5–7 Days',
    pace: 'Acclimatized',
    summary:
      'Cliffside monasteries, crisp mountain light, and high-altitude valleys planned carefully around rest and altitude.',
    editorialNote:
      'Ladakh strips travel down to wind, ochre rock, whitewashed walls, and generous mountain silence. Every itinerary begins with two gentle days in Leh so your body adapts naturally before crossing any pass.',
    highlights: [
      'Mandatory two-day acclimatization plan with calm orchard stays in Leh',
      'Morning chanting visit at cliffside Buddhist gompas across the Indus Valley',
      'Overland drive across sweeping valley floors toward Nubra or Pangong routes',
      'Home-hosted Ladakhi kitchen evening featuring barley tea and apricot preserves',
    ],
    practicalNote:
      'High altitude (3,500m+) requires slow pacing, hydration, sun protection, and medical clearance if you have heart or respiratory conditions.',
    imageUrl: '/src/assets/images/dest_ladakh_himalayas_1798662459829.jpg',
    imageAlt: 'Whitewashed monastery perched on a cliff overlooking a sunlit valley and river in Ladakh Himalayas',
    coordinatesLabel: '34.1526° N · 77.5771° E',
  },
];

export const EXPERIENCES: ExperienceItem[] = [
  {
    id: 'hospitality',
    index: '01',
    title: 'Private Hospitality & Quiet Stays',
    subtitle: 'Restored havelis, family estates, and unhurried morning rituals',
    description:
      'True Indian warmth happens in shaded verandahs over brass pots of masala chai and unscheduled conversations. We curate itineraries centered on character-rich stays rather than rushed checklists.',
    includedDetails: [
      'Balanced morning-and-evening pacing to avoid travel fatigue',
      'Thoughtful dietary preparation across vegetarian, vegan, and allergen needs',
      'Direct airport arrival briefings and local connectivity guidance',
    ],
    settingLabel: 'Heritage Havelis & Estates',
    durationLabel: 'Half-day to multi-night',
    imageUrl: '/src/assets/images/exp_hospitality_tea_1798662457798.jpg',
    imageAlt: 'Hand-hammered brass chai pot and stoneware cup with jasmine on a carved teak tray inside a heritage verandah',
    visualVariant: 'photo',
  },
  {
    id: 'crafts',
    index: '02',
    title: 'Living Crafts & Family Studios',
    subtitle: 'Meet weavers, metalworkers, and miniature painters in working spaces',
    description:
      'India’s craft traditions span centuries and remain alive inside family courtyards. We help travellers observe processes directly, understand regional provenance, and support makers transparently.',
    includedDetails: [
      'Hand-block natural dyeing and wooden block carving workshops',
      'Banarasi silk and Pashmina weaving introductions with fair context',
      'Clear pricing etiquette without commission-driven shopping stops',
    ],
    settingLabel: 'Jaipur · Varanasi · Kutch',
    durationLabel: '2–3 Hours',
    visualVariant: 'pattern-craft',
  },
  {
    id: 'culinary',
    index: '03',
    title: 'Regional Kitchens & Spice Trails',
    subtitle: 'Beyond generic menus into hyper-local home cooking',
    description:
      'Indian cuisine shifts dramatically every few hundred kilometres. Explore Malabar coastal stews, Rajasthani desert grains, and temple-town breakfasts with clear hygiene and comfort guidance.',
    includedDetails: [
      'Market walks explaining seasonal produce, lentils, and whole spices',
      'Small-group or private cooking sessions inside family homes',
      'Practical water, street-food, and spice-level orientation for newcomers',
    ],
    settingLabel: 'Kochi · Old Delhi · Udaipur',
    durationLabel: '3–4 Hours',
    visualVariant: 'pattern-spice',
  },
  {
    id: 'architecture',
    index: '04',
    title: 'Stepwells, Acoustics & Sacred Form',
    subtitle: 'Architecture read slowly with local historians and storytellers',
    description:
      'From symmetrical subterranean stepwells designed for monsoon water harvesting to carved timber temple halls, historical context transforms monuments from photo backdrops into living engineering.',
    includedDetails: [
      'Early-light visits timed for stillness and natural shadow geometry',
      'Contextual storytelling connecting astronomy, climate, and craft',
      'Accessible pacing notes for stairs, uneven stone, and shaded breaks',
    ],
    settingLabel: 'Rajasthan · Gujarat · Tamil Nadu',
    durationLabel: '2–4 Hours',
    visualVariant: 'pattern-architecture',
  },
];

export const TRUST_PASS_PILLARS: TrustPassPillar[] = [
  {
    index: '01',
    title: 'Pre-Arrival Cultural Briefing',
    description:
      'Plain-language guidance on e-Visa preparation, airport arrivals, SIM/eSIM options, tipping norms, clothing etiquette, and seasonal weather packing—before you pack a single bag.',
  },
  {
    index: '02',
    title: 'Transparent Planning Standards',
    description:
      'Every suggested route separates editorial ideas from verified live place details. We avoid undisclosed shopping detours, inflated tourist markups, and fabricated review scores.',
  },
  {
    index: '03',
    title: 'Emergency & Regional Orientation',
    description:
      'Clear local reference cards covering embassy contact pointers, regional medical preparation, altitude awareness, and day-to-day safety context tailored to each region on your route.',
  },
  {
    index: '04',
    title: 'Calm Companion Roadmap',
    description:
      'India Trust Pass is being built as an authenticated digital pass inside this platform—unifying your itinerary, orientation notes, and concierge requests in one private space.',
  },
];

export const PLANNING_STEPS: PlanningStep[] = [
  {
    number: '01',
    title: 'Share Your Rhythm & Curiosity',
    duration: '5 minutes',
    description:
      'Tell us your travel window, home country, pace preference, dietary comfort, and whether you lean toward architecture, waterways, mountains, or living culture.',
    deliverable: 'Initial regional fit & seasonality note',
  },
  {
    number: '02',
    title: 'Receive a Considered Route Outline',
    duration: 'Stage 2 concierge flow',
    description:
      'We shape a realistic route that respects Indian travel distances, seasonal heat or monsoon patterns, domestic flight timing, and recovery days between busy cities.',
    deliverable: 'Balanced day-by-day route structure',
  },
  {
    number: '03',
    title: 'Prepare with Confidence',
    duration: 'Pre-departure',
    description:
      'Review visa preparation checklists, cultural norms, photography etiquette, connectivity notes, and packing guidance tailored to the exact regions you plan to visit.',
    deliverable: 'Personal orientation dossier & Trust Pass brief',
  },
  {
    number: '04',
    title: 'Travel at Human Pace',
    duration: 'On the ground',
    description:
      'Arrive oriented instead of overwhelmed, with structured plans that leave room for quiet chai stops, local curiosity, and unscheduled discoveries along the way.',
    deliverable: 'Clear daily reference without rigid rushed checklists',
  },
];

export const FAQ_ITEMS: FaqEntry[] = [
  {
    id: 'what-is-india-visit',
    question: 'What is India Visit, and what stage is the platform in right now?',
    answer:
      'India Visit is an international travel concierge platform designed to help foreign travellers plan, understand, and experience India thoughtfully. This release is our Phase 1 frontend foundation introducing the visual identity, regional collections, and platform overview. Account sign-in, saved itineraries, live map routing, and server-side AI concierge workflows are scheduled for subsequent phases.',
  },
  {
    id: 'what-is-trust-pass',
    question: 'What is the India Trust Pass—is it a government visa?',
    answer:
      'No. The India Trust Pass is not a government-issued visa, insurance policy, or official state endorsement. It is our planned private companion framework inside India Visit that organizes pre-arrival cultural briefings, transparent planning checklists, regional safety orientation, and your saved trip preferences in one place. All official visas must be applied for directly through the Government of India’s official e-Visa portal.',
  },
  {
    id: 'best-time',
    question: 'When is the most comfortable season to visit India for the first time?',
    answer:
      'For most first-time international visitors exploring Rajasthan, Varanasi, Delhi, and Kerala, late October through early March offers the mildest, driest weather. High-altitude Himalayan regions such as Ladakh are best explored between May and September when mountain passes are open. Good itineraries always follow regional climate rather than trying to combine every corner of India in one trip.',
  },
  {
    id: 'how-many-days',
    question: 'How many regions should I realistically include in a 10–14 day trip?',
    answer:
      'India is vast and deeply textured. For a calm, memorable 10 to 14 day journey, we generally recommend two to three well-paired bases—for example, a Rajasthan heritage loop paired with calm time in Kerala, or a cultural pairing with quieter rural stays—rather than flying every second day.',
  },
  {
    id: 'safety-and-etiquette',
    question: 'How does India Visit support travellers unfamiliar with local customs or dietary needs?',
    answer:
      'Preparation removes most friction. Our planning guides focus on practical details: modest dress tips for sacred sites, footwear norms, respectful photography guidance, transparent pricing context, hydration and water safety basics, and clear vegetarian, vegan, or allergen communication notes.',
  },
  {
    id: 'why-no-testimonials',
    question: 'Why are there no star ratings or guest quotes on this page yet?',
    answer:
      'We do not publish fabricated reviews, borrowed quotes, or unverified partnership badges. Traveller reflections will appear here only after genuine completed journeys are verified with explicit guest consent.',
  },
];
