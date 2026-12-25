export default {
  name: 'Alderwick Objects',
  banner: 'Sample project: this business is fictional and takes no orders. Please do not enter real personal details.',
  colours: { accent: '#543451', paper: '#f7f0ed' },
  title: 'Request an item appraisal',
  fields: [
    { name: 'customer', label: 'Your name', type: 'text', max: 100, required: true },
    { name: 'email', label: 'Email address', type: 'email', max: 254, required: true },
    { name: 'phone', label: 'Phone number', type: 'phone', max: 32 },
    { name: 'item', label: 'Item name', type: 'text', max: 150, required: true },
    { name: 'description', label: 'Age, condition and maker’s marks', type: 'textarea', max: 3000, required: true },
  ],
  consent: 'I agree to Alderwick Objects contacting me about my appraisal.',
  success: 'Your request is in. Our appraiser will contact you about the next steps.',
  origins: ['https://alderwick.example'],
}
