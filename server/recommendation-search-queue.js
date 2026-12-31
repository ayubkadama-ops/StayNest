export async function processRecommendationSearchQueue(pool, limit = 100) {
  const batchSize = Number.isSafeInteger(limit) ? Math.min(Math.max(limit, 1), 500) : 100;
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [jobs] = await connection.query(
      `SELECT id,user_id userId,intent_key intentKey,search_area searchArea,
        property_type propertyType,transaction_type transactionType,search_day searchDay
       FROM recommendation_search_event_queue
       ORDER BY id LIMIT ? FOR UPDATE`,
      [batchSize]
    );

    for (const job of jobs) {
      await connection.execute(
        `INSERT INTO recommendation_search_events
          (user_id,intent_key,search_area,property_type,transaction_type,search_day,search_count,last_searched_at)
         SELECT ?,?,?,?,?,?,1,UTC_TIMESTAMP()
         WHERE NOT EXISTS (
           SELECT 1 FROM recommendation_preferences
           WHERE user_id=? AND is_enabled=FALSE
         )
         ON DUPLICATE KEY UPDATE
           search_count=LEAST(search_count+1,1000),last_searched_at=UTC_TIMESTAMP()`,
        [
          job.userId,
          job.intentKey,
          job.searchArea,
          job.propertyType,
          job.transactionType,
          job.searchDay,
          job.userId
        ]
      );
    }

    if (jobs.length) {
      await connection.query(
        `DELETE FROM recommendation_search_event_queue
         WHERE id IN (${jobs.map(() => '?').join(',')})`,
        jobs.map(job => job.id)
      );
    }
    await connection.commit();
    return jobs.length;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

export function startRecommendationSearchQueueWorker(pool) {
  let busy = false;
  const timer = setInterval(() => {
    if (busy) return;
    busy = true;
    void processRecommendationSearchQueue(pool)
      .catch(error => console.error('Recommendation search queue processing failed:', error.message))
      .finally(() => { busy = false; });
  }, 5000);
  timer.unref?.();
  return timer;
}
