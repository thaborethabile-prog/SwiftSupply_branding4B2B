(function () {
  const categories = [
    { id: 'drinkware', name: 'Drinkware', summary: 'Mugs and drink containers for teams, events and everyday use.' },
    { id: 'clothing', name: 'Clothing', summary: 'Apparel for company identity, events and workwear.' },
    { id: 'headwear', name: 'Headwear', summary: 'Branded caps and beanies for teams and promotions.' },
    { id: 'stationery', name: 'Stationery', summary: 'Useful branded paper goods and writing accessories.' },
    { id: 'office-accessories', name: 'Office accessories', summary: 'Desk and technology accessories for the workplace.' },
    { id: 'corporate-gifts', name: 'Corporate gifts', summary: 'Thoughtful branded gifts and promotional items.' },
    { id: 'identification-accessories', name: 'Identification and accessories', summary: 'Branded items that help teams stay identifiable.' },
    { id: 'custom-packaging', name: 'Custom packaging', summary: 'Food, beverage, retail and general branded packaging.' }
  ];

  const items = {
    drinkware: ['Travel mugs', 'Water bottles', 'Tumblers', 'Reusable drinking cups'],
    clothing: ['T-shirts', 'Polo shirts', 'Hoodies', 'Jackets', 'Workwear'],
    headwear: ['Baseball caps', 'Beanies'],
    stationery: ['Notebooks', 'Diaries', 'Pens', 'Folders', 'Document holders'],
    'office-accessories': ['Mousepads', 'USB flash drives', 'Desk organisers', 'Corporate desk accessories'],
    'corporate-gifts': ['Keyholders', 'Umbrellas', 'Gift sets', 'Promotional gift items'],
    'identification-accessories': ['Lanyards', 'Employee access cards', 'Name badges'],
    'custom-packaging': [
      'Food takeaway boxes', 'Burger boxes', 'Pizza boxes', 'Food trays', 'Paper food containers',
      'Sandwich packaging', 'Bakery boxes', 'Cake boxes', 'Pastry bags', 'Food wrapping paper',
      'Branded beverage cups', 'Disposable paper cups', 'Cold drink cups', 'Cup sleeves',
      'Beverage carriers', 'Bottle labels', 'Product labels', 'Paper shopping bags', 'Kraft paper bags',
      'Luxury shopping bags', 'Custom printed paper bags', 'Product packaging boxes', 'Retail packaging sleeves',
      'Tissue paper', 'Wrapping paper', 'Stickers', 'Sealing labels', 'Product tags', 'Packaging inserts',
      'Thank-you cards'
    ]
  };

  const slugify = value => value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const products = [{
    id: 'everyday-ceramic-mug',
    name: 'Everyday ceramic mug',
    category: 'drinkware',
    availability: 'customizable',
    description: 'Preview your artwork on the supplied ceramic mug model before requesting a bulk quote.',
    minimumOrder: 20,
    specifications: ['330 ml', 'White ceramic', 'Full-colour print'],
    customization: {
      mode: '3d',
      modelAsset: 'assets/cup.glb',
      modelVersion: 'supplied-cup-v1',
      brandingZones: ['front', 'back', 'left', 'right'],
      supportedPlacements: ['front', 'back', 'left', 'right', 'frontBack', 'leftRight']
    }
  }];

  for (const [category, names] of Object.entries(items)) {
    for (const name of names) {
      products.push({
        id: slugify(name),
        name,
        category,
        availability: 'coming-soon',
        description: null,
        specifications: []
      });
    }
  }

  window.SWIFT_CATALOG = { categories, products };
})();

