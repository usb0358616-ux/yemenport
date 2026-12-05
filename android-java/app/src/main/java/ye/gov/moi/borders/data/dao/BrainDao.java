package ye.gov.moi.borders.data.dao;

import androidx.room.Dao;
import androidx.room.Insert;
import androidx.room.OnConflictStrategy;
import androidx.room.Query;

import java.util.List;

import ye.gov.moi.borders.data.entity.BrainChatMessageEntity;
import ye.gov.moi.borders.data.entity.BrainFactEntity;
import ye.gov.moi.borders.data.entity.BrainHandwritingEntity;
import ye.gov.moi.borders.data.entity.BrainMappingEntity;
import ye.gov.moi.borders.data.entity.BrainRuleEntity;

@Dao
public interface BrainDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    void upsertRule(BrainRuleEntity rule);
    @Insert(onConflict = OnConflictStrategy.IGNORE)
    void insertRulesIfAbsent(List<BrainRuleEntity> rules);
    @Query("SELECT * FROM brain_rules ORDER BY isFoundational DESC, hits DESC")
    List<BrainRuleEntity> getAllRules();
    @Query("SELECT * FROM brain_rules WHERE enabled = 1")
    List<BrainRuleEntity> getEnabledRules();
    @Query("SELECT COUNT(*) FROM brain_rules")
    int countRules();

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    void upsertMapping(BrainMappingEntity mapping);
    @Query("SELECT * FROM brain_mappings WHERE sourceKey = :sourceKey LIMIT 1")
    BrainMappingEntity findMapping(String sourceKey);
    @Query("SELECT * FROM brain_mappings ORDER BY frequency DESC")
    List<BrainMappingEntity> getAllMappings();

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    void upsertFact(BrainFactEntity fact);
    @Insert(onConflict = OnConflictStrategy.IGNORE)
    void insertFactsIfAbsent(List<BrainFactEntity> facts);
    @Query("SELECT * FROM brain_facts ORDER BY hits DESC, updatedAt DESC")
    List<BrainFactEntity> getAllFacts();
    @Query("SELECT COUNT(*) FROM brain_facts")
    int countFacts();

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    void upsertHandwriting(BrainHandwritingEntity entry);
    @Query("SELECT * FROM brain_handwriting ORDER BY hits DESC")
    List<BrainHandwritingEntity> getAllHandwriting();
    @Query("SELECT COUNT(*) FROM brain_handwriting")
    int countHandwriting();

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    void insertChatMessage(BrainChatMessageEntity msg);
    @Query("SELECT * FROM brain_chat ORDER BY timestamp ASC LIMIT 120")
    List<BrainChatMessageEntity> getRecentChat();
    @Query("DELETE FROM brain_chat")
    void clearChat();

    @Query("DELETE FROM brain_rules WHERE isFoundational = 0")
    void deleteNonFoundationalRules();

    @Query("DELETE FROM brain_mappings")
    void deleteAllMappings();

    @Query("DELETE FROM brain_handwriting")
    void deleteAllHandwriting();
}
