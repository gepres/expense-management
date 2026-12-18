import { describe,it,expect } from 'vitest';
import {mapExpenseResponse} from '../../services/voice';
describe('Dictado en Gastos',()=>{
 it('conserva la hora y transforma 90 puntos en 90 %',()=>{
   expect(mapExpenseResponse({monto:35.9,fecha:'2026-11-03',hora:'20:14:00',confidence:90})).toMatchObject({monto:35.9,fecha:'2026-11-03',hora:'20:14',confidence:0.9});
 });
 it('conserva la compatibilidad y rechaza horas imposibles',()=>{
   expect(mapExpenseResponse({confidence:0.75,hora:'24:16'})).toMatchObject({confidence:0.75,hora:undefined});
   expect(mapExpenseResponse({confidenceScale:100,confidence:1}).confidence).toEqual(0.01);
 });
});
