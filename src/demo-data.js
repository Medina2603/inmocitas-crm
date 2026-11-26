/**
 * demo-data.js — Visitas de demostración (negocios y correos ficticios).
 * Se insertan solo en una base vacía y solo si SEED_DEMO no es "0".
 */
const pad = (n) => String(n).padStart(2, '0');
const dStr = (offsetDays) => {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

function demoAppointments() {
  return [
    {
      client_name: 'María Fernanda Gómez',
      business_name: 'Panadería La Espiga',
      phone: '+57 310 555 0182',
      email: 'maria.gomez@example.com',
      address: 'Cra. 7 #71-21, Local 2, Bogotá',
      date: dStr(0),
      time: '10:30',
      notes: 'Usa caja registradora manual. Interesada en inventario y facturación electrónica.',
      status: 'confirmada',
      contacted: 1,
    },
    {
      client_name: 'Carlos Ramírez',
      business_name: 'Ferretería El Tornillo',
      phone: '+57 320 555 7741',
      email: 'carlos.ramirez@example.com',
      address: 'Calle 100 #11-60, Local 5, Bogotá',
      date: dStr(0),
      time: '15:00',
      notes: 'Primera visita. Llevar demo del módulo de inventario.',
      status: 'pendiente',
      contacted: 0,
    },
    {
      client_name: 'Laura Jiménez',
      business_name: 'Restaurante Sazón Criollo',
      phone: '+57 315 555 2290',
      email: 'laura.jimenez@example.com',
      address: 'Av. 19 #120-71, Bogotá',
      date: dStr(1),
      time: '09:00',
      notes: 'Segunda visita: quiere ver comandas en tablet y cierre de caja.',
      status: 'confirmada',
      contacted: 1,
    },
    {
      client_name: 'Andrés Torres',
      business_name: 'Droguería Salud Total',
      phone: '+57 301 555 8810',
      email: 'andres.torres@example.com',
      address: 'Cra. 15 #93-75, Bogotá',
      date: dStr(2),
      time: '11:00',
      notes: 'Tiene 3 sedes. Preguntar por licencias multi-sucursal.',
      status: 'pendiente',
      contacted: 0,
    },
    {
      client_name: 'Diana Castaño',
      business_name: 'Boutique Aurora',
      phone: '+57 312 555 4455',
      email: 'diana.castano@example.com',
      address: 'Calle 26 #68-35, Local 14, Bogotá',
      date: dStr(4),
      time: '16:30',
      notes: 'Esperando aprobación del socio para la propuesta.',
      status: 'pendiente',
      contacted: 1,
    },
    {
      client_name: 'Julián Mejía',
      business_name: 'Papelería Mundo Escolar',
      phone: '+57 318 555 9032',
      email: 'julian.mejia@example.com',
      address: 'Cra. 11 #82-01, Bogotá',
      date: dStr(-2),
      time: '14:00',
      notes: 'Cierre exitoso. Firmó plan anual.',
      status: 'completada',
      contacted: 1,
    },
    {
      client_name: 'Paola Rincón',
      business_name: 'Minimercado Don Pepe',
      phone: '+57 304 555 1188',
      email: 'paola.rincon@example.com',
      address: 'Calle 53 #25-40, Bogotá',
      date: dStr(-5),
      time: '10:00',
      notes: 'El local estaba cerrado. Reagendar.',
      status: 'cancelada',
      contacted: 1,
    },
  ];
}

module.exports = { demoAppointments };
