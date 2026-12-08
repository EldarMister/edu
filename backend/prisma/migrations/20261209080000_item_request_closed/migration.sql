-- «Закрыта»: заявку больше нечем выполнить (заказ оплачен, блюдо уже отменено или возвращено). Не решение администратора.
ALTER TYPE "OrderItemCancellationStatus" ADD VALUE IF NOT EXISTS 'closed';
