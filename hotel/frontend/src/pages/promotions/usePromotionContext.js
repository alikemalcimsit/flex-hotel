import { useMemo } from 'react';
import { useT } from '../../i18n/index.jsx';
import { useHotelContext } from '../../lib/useHotel.js';
import { useRoomTypes } from '../rooms/useRoomTypes.js';

/**
 * Promosyon ekranlarının ortak bağlamı: kuralın okunur cümlesi için oda tipi
 * adı, pansiyon adı ve otelin para birimi (bkz. `describeRule`).
 */
export function usePromotionContext() {
  const t = useT();
  const { roomTypes } = useRoomTypes();
  const hotel = useHotelContext();
  return useMemo(() => {
    const names = new Map(roomTypes.map((type) => [type.id, type.name]));
    return {
      roomTypes,
      currency: hotel.data?.currency ?? '',
      roomTypeName: (id) => names.get(id) ?? t('promotions.deletedRoomType'),
      boardLabel: (board) => t(`reservations.board.${board}`, board).split(' — ')[1] ?? board,
    };
  }, [roomTypes, hotel.data?.currency, t]);
}
