ALTER TABLE wuye_wf_instance
    DROP INDEX uk_wf_instance_business,
    ADD INDEX idx_wf_instance_business (module, record_id);
