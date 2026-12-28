import { useRouter } from 'next/router';
import Link from 'next/link';
import { AiProductSummary } from '../../components/game-detail/AiProductSummary';
import { GameGallery } from '../../components/game-detail/GameGallery';
import { PurchasePanel } from '../../components/game-detail/PurchasePanel';
import { ReviewForm } from '../../components/game-detail/ReviewForm';
import { ReviewList } from '../../components/game-detail/ReviewList';
import {
  GameDetailLoadingState,
  GameDetailNotFoundState,
} from '../../components/game-detail/DetailState';
import { useGameDetail } from '../../hooks/useGameDetail';

export default function GameDetail() {
  const router = useRouter();
  const {
    game,
    loading,
    reviews,
    newReview,
    isSubmitting,
    selectedShot,
    selectedVariantId,
    galleryShots,
    priceInfo,
    setNewReview,
    setSelectedShot,
    setSelectedVariantId,
    handleSubmitReview,
    handleAddToWishlist,
    handleAddToCart,
  } = useGameDetail({ id: router.query.id, isReady: router.isReady });

  if (loading) {
    return <GameDetailLoadingState />;
  }

  if (!game) {
    return <GameDetailNotFoundState />;
  }

  return (
    <main className="steam-shell purchase-flow">
      <section className="shop-width">
        <Link href="/" className="mb-4 inline-block text-sm text-[#8fb8d5] transition hover:text-[#66c0f4]">
          ← 返回商店
        </Link>

        <div>
          <div className="detail-layout">
            <GameGallery
              gameName={game.name}
              description={game.description}
              shots={galleryShots}
              selectedShot={selectedShot}
              onSelectShot={setSelectedShot}
            />
            <div className="buy-side">
              <PurchasePanel
                gameId={game.id}
                priceInfo={priceInfo}
                variants={game.variants}
                selectedVariantId={selectedVariantId}
                onSelectVariant={setSelectedVariantId}
                onAddToCart={handleAddToCart}
                onAddToWishlist={handleAddToWishlist}
                onGoToCart={() => router.push('/cart')}
              />
            </div>
            <div className="detail-extras">
            <AiProductSummary game={game} />
            </div>
          </div>
        </div>

        <details className="shop-disclosure">
          <summary className="cursor-pointer text-xl font-black text-[#d8e6f3]">
            玩家心得與評論
          </summary>
          <section className="mt-5 grid gap-5 lg:grid-cols-[0.95fr_1.05fr]">
            <ReviewForm
              value={newReview}
              isSubmitting={isSubmitting}
              onChange={setNewReview}
              onSubmit={handleSubmitReview}
            />
            <ReviewList reviews={reviews} />
          </section>
        </details>
      </section>
    </main>
  );
}
