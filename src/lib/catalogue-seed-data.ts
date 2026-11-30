export type CatalogueSeedImage = { filename: string; alt: string };

export type CatalogueSeedService = {
  name: string;
  category: string;
  price?: number;
  description: string;
  fullDescription?: string;
  images?: CatalogueSeedImage[];
  managed?: boolean;
  legacyNames?: string[];
};

export type CatalogueSeedExtra = {
  key: string;
  name: string;
  unitPrice?: number;
  method: "PER_NAIL" | "PER_DESIGN";
  description: string;
  fullDescription: string;
  active: boolean;
  images?: CatalogueSeedImage[];
};

export const initialCatalogueServices: CatalogueSeedService[] = [
  {
    name: "Plain Short Set",
    legacyNames: ["Plain Set"],
    managed: true,
    category: "Acrylic Nail Sets",
    price: 150,
    description: "A neat, short acrylic set with a smooth finish for a simple and elegant everyday look.",
    fullDescription: "Enjoy a beautiful set of short acrylic nails designed for a clean and polished appearance. Perfect for clients who prefer shorter nails while still enjoying the added length, shape and finish of acrylic enhancements. Choose your preferred plain colour for a simple, timeless look.",
    images: [],
  },
  {
    name: "Plain Medium Set",
    managed: true,
    category: "Acrylic Nail Sets",
    price: 180,
    description: "Stylish medium-length acrylic nails with a smooth, solid-colour finish.",
    fullDescription: "Get the perfect balance between length and practicality with a medium-length acrylic set. These nails offer a stylish appearance while remaining suitable for everyday activities. Finished in your preferred plain colour for a neat and polished look.",
    images: [{ filename: "IMG-20261122-WA0011.jpg", alt: "Solid-colour nail finish; application technique is not established from the photograph." }],
  },
  {
    name: "Plain Long & Extra Long Set",
    managed: true,
    category: "Acrylic Nail Sets",
    price: 200,
    description: "Long acrylic extensions for a bold, elegant and eye-catching look.",
    fullDescription: "Make a statement with long or extra-long acrylic extensions. This set is ideal for clients who love additional length and a more dramatic nail appearance. Finished in your preferred solid colour for a sleek and confident look.",
    images: [],
  },
  {
    name: "Ombré",
    legacyNames: ["Ombré Set"],
    managed: true,
    category: "Acrylic Nail Sets",
    price: 230,
    description: "Beautiful blended colours that create a soft, seamless gradient across your nails.",
    fullDescription: "Add a touch of elegance with an ombré acrylic set. This design features a gradual blend between colours, creating a smooth transition and beautifully balanced finish. Perfect for clients who love a soft and sophisticated nail design.",
    images: [
      { filename: "IMG-20261027-WA0005.jpg", alt: "Acrylic nails with a yellow-to-orange ombré gradient." },
    ],
  },
  {
    name: "French",
    legacyNames: ["French Set"],
    managed: true,
    category: "Acrylic Nail Sets",
    price: 250,
    description: "A timeless French-tip acrylic set with a clean base and beautifully defined tips.",
    fullDescription: "Keep it classy with a French acrylic set. Featuring a natural-looking base complemented by beautifully defined tips, this design delivers a clean, elegant and timeless appearance. Perfect for everyday wear, special occasions or clients who love a classic finish.",
    images: [
      { filename: "IMG-20261122-WA0012.jpg", alt: "Black French-tip manicure with dotted accents." },
      { filename: "IMG-20261122-WA0007.jpg", alt: "Classic French-tip manicure." },
      { filename: "IMG-20261027-WA0010.jpg", alt: "French-tip manicure with a natural base." },
    ],
  },
  {
    name: "Plain Pedicure",
    managed: true,
    category: "Pedicures",
    price: 120,
    description: "A refreshing pedicure with a neat finish and your preferred plain nail colour.",
    fullDescription: "Treat your feet to a neat and refreshing pedicure. This service focuses on giving your toenails a clean, polished appearance with your preferred plain colour. A lovely choice for clients who appreciate a simple and well-maintained look.",
    images: [
      { filename: "IMG-20261027-WA0004.jpg", alt: "Pedicure with a plain pink polish finish." },
      { filename: "IMG-20261122-WA0016.jpg", alt: "Pedicure with a plain cream finish." },
    ],
  },
  {
    name: "French Pedicure",
    managed: true,
    category: "Pedicures",
    price: 150,
    description: "A classic French-tip pedicure for a clean, polished and elegant finish.",
    fullDescription: "Give your toes a timeless finish with a French pedicure. This style combines a soft base with beautifully defined tips, creating a clean and elegant appearance. Perfect for holidays, special occasions or simply keeping your feet looking beautiful.",
    images: [
      { filename: "IMG-20261122-WA0010.jpg", alt: "French-style pedicure with pale, defined tips." },
      { filename: "IMG-20261027-WA0003.jpg", alt: "French-style toes shown alongside a manicure; the pedicure finish is visible." },
    ],
  },
  {
    name: "Plain Gel X Set",
    legacyNames: ["Plain Gel Set"],
    managed: true,
    category: "Gel Nail Sets",
    price: 140,
    description: "Beautiful full-cover Gel X extensions with a smooth, glossy plain-colour finish.",
    fullDescription: "Enjoy the beauty of nail extensions with a Gel X set. This service uses full-cover gel extensions to create your desired nail length and shape, finished with your preferred plain colour. Ideal for clients looking for a stylish and polished set.",
    images: [
      { filename: "IMG-20261122-WA0009.jpg", alt: "Plain cream nail extensions showing a solid-colour finish; application technique is not established from the photograph." },
    ],
  },
  {
    name: "Plain Gel Overlay",
    managed: true,
    category: "Gel Nail Sets",
    price: 130,
    description: "A smooth, glossy gel finish applied over your natural nails.",
    fullDescription: "Enhance your natural nails with a plain gel overlay. This service applies a gel coating over your existing natural nails, giving them a smooth, glossy and polished appearance without adding full-cover extensions. Choose your preferred plain colour for a beautiful finish.",
    images: [
      { filename: "IMG-20261122-WA0011.jpg", alt: "Plain glossy colour finish; whether this is an overlay cannot be established from the photograph." },
    ],
  },
  {
    name: "Plain Gel Pedicure",
    managed: true,
    category: "Pedicures",
    price: 100,
    description: "A glossy gel pedicure with a beautiful plain-colour finish.",
    fullDescription: "Keep your toes looking fresh with a plain gel pedicure. This service gives your toenails a smooth, glossy gel finish in your preferred colour. Perfect for clients who want a neat and polished look.",
    images: [],
  },
  {
    name: "Buff & Shine",
    legacyNames: ["Buff N' Shine"],
    managed: true,
    category: "Nail Care",
    price: 100,
    description: "A simple nail treatment that leaves your natural nails smooth, neat and naturally shiny.",
    fullDescription: "Give your natural nails a little attention with a buff and shine treatment. The nails are gently smoothed and buffed to improve their appearance and bring out a natural-looking shine. Ideal for clients who prefer to keep their nails natural without applying coloured enhancements.",
    images: [],
  },
  { name: "Gel French Set", category: "Gel Nail Sets", price: 130, description: "A crisp French finish with gel polish." },
  { name: "Gel French Pedicure", category: "Pedicures", price: 120, description: "A clean French pedicure finished with gel." },
  { name: "Acrylic Infills", category: "Additional Services", description: "Refresh and rebalance existing acrylic enhancements." },
  { name: "Acrylic Removal / Soak-Off", category: "Additional Services", description: "Careful removal of acrylic product." },
  { name: "Gel Removal", category: "Additional Services", description: "Careful removal of gel polish." },
  { name: "Nail Repair", category: "Additional Services", description: "A repair for a broken or chipped nail." },
];

export const initialCatalogueExtras: CatalogueSeedExtra[] = [
  {
    key: "nail-art",
    name: "Nail Art",
    unitPrice: 10,
    method: "PER_NAIL",
    description: "Add creative designs and decorative details to your nails.",
    fullDescription: "Personalise your nails with beautiful nail art. Choose from creative patterns, decorative details and unique designs to give your manicure an individual touch. Nail art is charged per nail, allowing you to customise your look.",
    active: true,
    images: [
      { filename: "IMG-20261122-WA0015.jpg", alt: "Decorative nail art with a flower and French-tip accents." },
      { filename: "IMG-20261027-WA0008.jpg", alt: "Nail art with small decorative dots." },
      { filename: "IMG-20261122-WA0013.jpg", alt: "Decorative nail art with a flower accent." },
    ],
  },
  {
    key: "rhinestones",
    name: "Rhinestones",
    unitPrice: 10,
    method: "PER_NAIL",
    description: "Add sparkling rhinestone details for a glamorous nail finish.",
    fullDescription: "Add a little sparkle to your manicure with decorative rhinestones. These embellishments bring extra detail and glamour to your chosen nail design. Rhinestones are charged per nail, depending on how many nails you choose to decorate.",
    active: true,
  },
  {
    key: "chrome",
    name: "Chrome",
    unitPrice: 10,
    method: "PER_NAIL",
    description: "Give your nails a reflective metallic finish with a beautiful chrome effect.",
    fullDescription: "Make your manicure stand out with a chrome finish. This effect adds a smooth, reflective metallic appearance to your nails, creating a stylish and eye-catching result. Chrome is charged per nail.",
    active: true,
  },
  {
    key: "3d-effect",
    name: "3D Effect",
    unitPrice: 15,
    method: "PER_NAIL",
    description: "Add raised decorative details for a unique three-dimensional nail design.",
    fullDescription: "Take your nail design further with a 3D effect. This add-on introduces raised decorative elements that add texture, depth and personality to your manicure. The price is charged per nail.",
    active: true,
    images: [{ filename: "IMG-20261122-WA0014.jpg", alt: "Raised decorative details and embellishments visible on the finished nails." }],
  },
  {
    key: "marble-effect",
    name: "Marble Effect",
    method: "PER_DESIGN",
    description: "Add a beautiful marble-inspired pattern for an elegant and artistic nail finish.",
    fullDescription: "Give your nails a sophisticated look with a marble effect. This design creates a marble-inspired pattern using blended colours and artistic detailing, resulting in a unique and elegant finish.",
    active: false,
  },
];

export const initialCataloguePackages = [
  { name: "Plain Acrylic + Plain Pedicure", serviceNames: ["Plain Short Set", "Plain Pedicure"] },
  { name: "Ombré + Plain Pedicure", serviceNames: ["Ombré", "Plain Pedicure"] },
  { name: "French + French Pedicure", serviceNames: ["French", "French Pedicure"] },
  { name: "Plain Gel + Plain Gel Pedicure", serviceNames: ["Plain Gel X Set", "Plain Gel Pedicure"] },
  { name: "Gel French + Gel French Pedicure", serviceNames: ["Gel French Set", "Gel French Pedicure"] },
];
