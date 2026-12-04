<?php
declare(strict_types=1);

namespace Synra\Pay\Model;

use Magento\Sales\Api\Data\OrderInterface;
use Magento\Sales\Model\Order;
use Magento\Sales\Model\ResourceModel\Order\CollectionFactory as OrderCollectionFactory;

/**
 * Finds the Magento order behind a SynraPay reference. The full Direct API
 * order id and the merchant order id (MAG-…) live in the payment's
 * additional_information; sales_order.ext_order_id (indexed) holds the first
 * 32 characters of the Direct API order id.
 */
class OrderFinder
{
    const EXT_ORDER_ID_LENGTH = 32;

    /** @var OrderCollectionFactory */
    private $collectionFactory;

    public function __construct(OrderCollectionFactory $collectionFactory)
    {
        $this->collectionFactory = $collectionFactory;
    }

    /**
     * What goes in sales_order.ext_order_id: the column holds 32 characters and
     * a Direct API order id has 36, so only its start fits. It narrows the
     * search; the full id is always read from the payment.
     */
    public static function extKey(string $directOrderId): string
    {
        return substr($directOrderId, 0, self::EXT_ORDER_ID_LENGTH);
    }

    public function byDirectOrderId(string $directOrderId): ?Order
    {
        if ($directOrderId === '') {
            return null;
        }
        $c = $this->collectionFactory->create();
        $c->addFieldToFilter('ext_order_id', self::extKey($directOrderId))->setPageSize(5);
        /** @var Order $o */
        foreach ($c as $o) {
            $payment = $o->getPayment();
            if ($payment && (string) $payment->getAdditionalInformation(OrderSettler::META_DIRECT_ORDER) === $directOrderId) {
                return $o;
            }
        }
        return null;
    }

    public function byMerchantOrderId(string $merchantOrderId): ?Order
    {
        if ($merchantOrderId === '' || !preg_match('/^MAG-[A-Z0-9-]{8,40}$/', $merchantOrderId)) {
            return null;
        }
        $c = $this->collectionFactory->create();
        $c->join(['p' => 'sales_order_payment'], 'p.parent_id = main_table.entity_id', [])
          ->addFieldToFilter('p.method', Config::CODE)
          ->addFieldToFilter('p.additional_information', ['like' => '%"' . OrderSettler::META_MERCHANT_ORDER . '":"' . $merchantOrderId . '"%'])
          ->setPageSize(1);
        $o = $c->getFirstItem();
        return $o && $o->getId() ? $o : null;
    }

    /** @return OrderInterface|Order|null */
    public function find(string $merchantOrderId, string $directOrderId): ?Order
    {
        return $this->byDirectOrderId($directOrderId) ?: $this->byMerchantOrderId($merchantOrderId);
    }
}
