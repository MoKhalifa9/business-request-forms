export default {
  name: 'Fern & Folio',
  banner: 'Sample project: this business is fictional and takes no orders. Please do not enter real personal details.',
  colours: { accent: '#225448', paper: '#f6f3e9' },
  title: 'Order custom stationery',
  fields: [
    { name: 'customer', label: 'Your name', type: 'text', max: 100, required: true },
    { name: 'email', label: 'Email address', type: 'email', max: 254, required: true },
    { name: 'product', label: 'What can we make?', type: 'select', max: 50, required: true,
      options: ["Wedding invitations","Note cards","Letterhead"] },
    { name: 'deadline', label: 'Needed by', type: 'date', max: 10 },
    { name: 'brief', label: 'Quantity, colours and design ideas', type: 'textarea', max: 2000, required: true },
  ],
  consent: 'I agree to Fern & Folio contacting me about my order.',
  success: 'We received your request. We’ll email you to confirm the design and price before printing.',
  origins: ['https://fern.example'],
}
