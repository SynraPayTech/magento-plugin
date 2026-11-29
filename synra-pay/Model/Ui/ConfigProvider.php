<?php
declare(strict_types=1);

namespace Synra\Pay\Model\Ui;

use Magento\Checkout\Model\ConfigProviderInterface;
use Magento\Framework\App\CacheInterface;
use Magento\Framework\App\ObjectManager;
use Magento\Framework\UrlInterface;
use Magento\Framework\View\Asset\Repository as AssetRepository;
use Synra\Pay\Model\Config;
use Synra\Pay\Model\HostedSession;

/**
 * window.checkoutConfig.payment.synra_pay — what the checkout page needs. The
 * Merchant ID and API key are NOT in it: only the store signs calls.
 */
class ConfigProvider implements ConfigProviderInterface
{
    /** @var Config */
    private $config;
    /** @var UrlInterface */
    private $urlBuilder;
    /** @var AssetRepository */
    private $assets;

    /** @var CacheInterface */
    private $cache;

    /**
     * $cache is optional so a store whose compiled dependency list is older than
     * this version still constructs the class.
     */
    public function __construct(Config $config, UrlInterface $urlBuilder, AssetRepository $assets, ?CacheInterface $cache = null)
    {
        $this->config     = $config;
        $this->urlBuilder = $urlBuilder;
        $this->assets     = $assets;
        $this->cache      = $cache ?: ObjectManager::getInstance()->get(CacheInterface::class);
    }

    /** Did SynraPay offer Apple Pay the last time a session was opened here (HostedSession::open)? */
    private function appleOffered(): bool
    {
        try {
            return (string) $this->cache->load(HostedSession::APPLE_KEY . $this->config->mode()) === '1';
        } catch (\Throwable $e) {
            return false;
        }
    }

    public function getConfig()
    {
        if (!$this->config->isActive()) {
            return [];
        }
        $own     = $this->config->titleIsOwn();
        $offered = !$own && $this->appleOffered();
        return [
            'payment' => [
                Config::CODE => [
                    // The name follows the methods on offer unless the merchant typed
                    // one: drawn first from the last session's answer on Apple Pay
                    // (HostedSession::open), then from what the page really shows.
                    'title'        => $own ? $this->config->title() : (string) __($offered ? Config::TITLE_APPLE : Config::TITLE_CARDS),
                    'titleOwn'     => $own,
                    'titleCards'   => (string) __(Config::TITLE_CARDS),
                    'titleApple'   => (string) __(Config::TITLE_APPLE),
                    'appleOffered' => $offered,
                    'icon'        => $this->assets->getUrl('Synra_Pay::images/synrapay.png'),
                    'mode'        => $this->config->mode(),
                    'sdkUrl'      => $this->config->sdkUrl(),
                    'sessionUrl'  => $this->urlBuilder->getUrl('synra/hs/session', ['_secure' => true]),
                    'confirmUrl'  => $this->urlBuilder->getUrl('synra/hs/confirm', ['_secure' => true]),
                    // Where a cancelled or declined payment sends the shopper (Controller\Hs\Failed).
                    'failedUrl'   => $this->urlBuilder->getUrl('synra/hs/failed', ['_secure' => true]),
                    'successUrl'  => $this->urlBuilder->getUrl('checkout/onepage/success', ['_secure' => true]),
                    'hsField'     => HostedSession::HS_FIELD,
                    'dialCodes'   => \Synra\Pay\Model\DialCodes::CODES,
                    'i18n'        => [
                        'or'         => (string) __('or'),
                        'processing' => (string) __('Processing your payment…'),
                        'confirming' => (string) __('Confirming your payment…'),
                        'declined'   => (string) __('Your payment was not completed. Please try again or use another card.'),
                        'notReady'   => (string) __('The card form is still loading.'),
                        'incomplete' => (string) __('Please complete your card details.'),
                        'expired'    => (string) __('The card session expired. A new one is loading…'),
                        'sdkFailed'  => (string) __('Could not load the SynraPay card form.'),
                    ],
                ],
            ],
        ];
    }
}
